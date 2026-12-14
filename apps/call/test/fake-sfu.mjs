// A stand-in for Cloudflare Realtime's SFU API and TURN credentials
// endpoint, for the Worker tests: it keeps sessions and tracks as the API
// describes them and records every call, but carries no media and returns
// placeholder SDP. Real media needs the real SFU (see AGENTS.md).

import { createServer } from "node:http";

/**
 * An answer to a browser's offer, made from the offer itself: directions
 * and simulcast flipped, DTLS role passive. A browser accepts it, so the
 * client's whole publish path runs, though ICE never connects: there's no
 * media server behind it.
 */
export function answerFor(offer) {
  const lines = offer.split(/\r?\n/).filter(Boolean);
  const out = [];
  for (const line of lines) {
    if (
      /^a=(candidate|end-of-candidates|ssrc|ssrc-group|msid:|ice-options)/.test(
        line,
      )
    )
      continue;
    if (line.startsWith("a=setup:")) out.push("a=setup:passive");
    else if (line === "a=sendonly") out.push("a=recvonly");
    else if (line === "a=recvonly") out.push("a=sendonly");
    else if (line.startsWith("a=simulcast:send "))
      out.push(line.replace("send", "recv"));
    else if (/^a=rid:\S+ send/.test(line))
      out.push(line.replace(" send", " recv"));
    else out.push(line);
  }
  return `${out.join("\r\n")}\r\n`;
}

export async function startFakeSfu({ subscriptions = true } = {}) {
  const calls = [];
  // Set by a test: called with each request before it's answered. It may
  // return a promise to hold the answer back, and may resolve to
  // `{ status, body }` to answer in the fake's place.
  const hooks = { intercept: null };
  const sessions = new Map(); // id -> { mids: number, tracks: Map<trackName, mid> }
  let nextSession = 1;

  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const json = body ? JSON.parse(body) : null;
    const url = new URL(req.url, "http://x");
    const call = {
      method: req.method,
      path: url.pathname,
      body: json,
      auth: req.headers.authorization,
    };
    calls.push(call);
    const send = (status, payload) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    const instead = await hooks.intercept?.(call);
    if (instead) return send(instead.status, instead.body);

    if (url.pathname.startsWith("/v1/turn/keys/")) {
      return send(201, {
        iceServers: [
          { urls: ["stun:stun.cloudflare.com:3478"] },
          {
            urls: ["turns:turn.cloudflare.com:443?transport=tcp"],
            username: "u",
            credential: "c",
          },
        ],
      });
    }
    const m = url.pathname.match(
      /^\/v1\/apps\/[^/]+\/sessions\/(new|[^/]+)(\/.*)?$/,
    );
    if (!m)
      return send(404, {
        errorCode: "not_found",
        errorDescription: url.pathname,
      });
    if (m[1] === "new") {
      if (body)
        return send(400, {
          errorCode: "body",
          errorDescription: "sessions/new takes no body",
        });
      const id = `sess${nextSession++}`;
      sessions.set(id, { mids: 0, tracks: new Map() });
      return send(201, { sessionId: id });
    }
    const session = sessions.get(m[1]);
    if (!session)
      return send(404, {
        errorCode: "session_not_found",
        errorDescription: m[1],
      });
    switch (`${req.method} ${m[2]}`) {
      case "POST /tracks/new": {
        if (json.sessionDescription?.type === "offer") {
          for (const t of json.tracks) session.tracks.set(t.trackName, t.mid);
          return send(200, {
            sessionDescription: {
              type: "answer",
              sdp: json.sessionDescription.sdp.startsWith("v=0")
                ? answerFor(json.sessionDescription.sdp)
                : "fake-answer",
            },
            tracks: json.tracks.map((t) => ({
              mid: t.mid,
              trackName: t.trackName,
            })),
          });
        }
        const tracks = json.tracks.map((t) => {
          const publisher = sessions.get(t.sessionId);
          // A browser can't be handed a made-up SFU offer, so a browser test
          // turns subscriptions off and every pull fails cleanly.
          if (!subscriptions || !publisher?.tracks.has(t.trackName))
            return {
              sessionId: t.sessionId,
              trackName: t.trackName,
              errorCode: "track_not_found",
            };
          return {
            mid: String(session.mids++ + 100),
            sessionId: t.sessionId,
            trackName: t.trackName,
          };
        });
        // Nothing allocated, nothing to negotiate.
        if (tracks.every((t) => t.errorCode))
          return send(200, { requiresImmediateRenegotiation: false, tracks });
        return send(200, {
          requiresImmediateRenegotiation: true,
          sessionDescription: { type: "offer", sdp: "fake-offer" },
          tracks,
        });
      }
      case "PUT /renegotiate":
        return send(200, {});
      case "PUT /tracks/close":
        for (const [name, mid] of session.tracks)
          if (json.tracks.some((t) => t.mid === mid))
            session.tracks.delete(name);
        return send(200, {
          requiresImmediateRenegotiation: false,
          ...(json.force
            ? {}
            : {
                sessionDescription: {
                  type: "answer",
                  sdp: json.sessionDescription.sdp.startsWith("v=0")
                    ? answerFor(json.sessionDescription.sdp)
                    : "fake-close-answer",
                },
              }),
          tracks: json.tracks.map((t) => ({ mid: t.mid })),
        });
      case "PUT /tracks/update":
        return send(200, {
          requiresImmediateRenegotiation: false,
          tracks: json.tracks.map((t) => ({ mid: t.mid })),
        });
      default:
        return send(404, { errorCode: "not_found", errorDescription: m[2] });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    calls,
    hooks,
    close: () => server.close(),
  };
}

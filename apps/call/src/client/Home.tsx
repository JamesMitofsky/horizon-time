import { useEffect, useState } from "react";
import {
  createRoom,
  devSignIn,
  fetchMe,
  refusalText,
  signOut,
  ApiError,
  type Me,
} from "./api.ts";
import { navigate } from "./main.tsx";

const PROVIDER_NAMES = { github: "GitHub", google: "Google" } as const;

export function Home() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devName, setDevName] = useState("");

  const load = () => fetchMe().then(setMe, (e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  async function newCall() {
    setError(null);
    try {
      const { slug } = await createRoom();
      navigate(`/r/${slug}`);
    } catch (e) {
      setError(
        e instanceof ApiError
          ? (refusalText[e.message] ?? e.message)
          : String(e),
      );
    }
  }

  if (!me) return <main className="page narrow">{error ?? "Loading…"}</main>;
  return (
    <main className="page narrow">
      <h1>Video calls</h1>
      {me.user ? (
        <>
          <p>Signed in as {me.user.name}.</p>
          <div className="row">
            <button className="primary" onClick={newCall}>
              New call
            </button>
            <button onClick={() => void signOut().then(load)}>Sign out</button>
          </div>
        </>
      ) : (
        <>
          <p>
            Sign in to start a call. Anyone with the link can join it, no
            account needed.
          </p>
          <div className="row">
            {me.providers.map((p) => (
              <a
                key={p}
                className="button primary"
                href={`/api/auth/${p}/start?next=/`}
              >
                Sign in with {PROVIDER_NAMES[p]}
              </a>
            ))}
          </div>
          {me.devLogin && (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void devSignIn(devName).then(load, (err: Error) =>
                  setError(err.message),
                );
              }}
            >
              <input
                placeholder="Local sign-in name"
                value={devName}
                onChange={(e) => setDevName(e.target.value)}
              />
              <button type="submit">Sign in locally</button>
            </form>
          )}
          {!me.providers.length && !me.devLogin && (
            <p className="muted">No sign-in provider is configured.</p>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </main>
  );
}

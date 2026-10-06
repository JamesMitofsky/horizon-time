<script lang="ts">
  import { evalRows } from "@/lib/coach-eval-data";

  let open = $state<Record<number, boolean>>({});
  const toggle = (i: number) => (open = { ...open, [i]: !open[i] });

  function scoreStyle(s: number): string {
    if (s >= 3) return "background:#D4EDDA;color:#155724";
    if (s >= 2) return "background:#FFF3CD;color:#856404";
    return "background:#F8D7DA;color:#721c24";
  }

  const headers = [
    "Model",
    "Test",
    "User description",
    "Score",
    "Eval reasoning",
  ];
</script>

<details>
  <summary
    style="cursor:pointer;font-size:14px;font-weight:500;color:#555;padding:4px 0;user-select:none"
  >
    See complete dataset ({evalRows.length} rows)
  </summary>
  <div style="margin-top:12px;overflow-x:auto;font-family:sans-serif">
    <table
      style="border-collapse:collapse;width:100%;font-size:12px;table-layout:fixed"
    >
      <colgroup>
        <col style="width:130px" /><col style="width:160px" /><col
          style="width:150px"
        /><col style="width:52px" /><col />
      </colgroup>
      <thead>
        <tr style="background:#fafafa">
          {#each headers as h}
            <th
              style="text-align:left;padding:7px 8px;border-bottom:1px solid #eee;color:#aaa;font-weight:500;font-size:11px"
              >{h}</th
            >
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each evalRows as r, i}
          <tr style={`background:${i % 2 === 0 ? "#fff" : "#fafafa"}`}>
            <td
              style="padding:7px 8px;border-bottom:0.5px solid #f0f0f0;word-break:break-word"
            >
              <div style="font-weight:500;color:#444;margin-bottom:6px">
                {r.provider}
              </div>
              <button
                onclick={() => toggle(i)}
                style="background:none;border:0.5px solid #ccc;border-radius:6px;padding:2px 10px;cursor:pointer;font-size:14px;color:#666;line-height:1;width:32px"
              >
                {open[i] ? "−" : "+"}
              </button>
            </td>
            <td
              style="padding:7px 8px;border-bottom:0.5px solid #f0f0f0;color:#666;word-break:break-word"
              >{r.test}</td
            >
            <td
              style="padding:7px 8px;border-bottom:0.5px solid #f0f0f0;color:#888;word-break:break-word"
              >{r.userDesc}</td
            >
            <td
              style="padding:7px 8px;border-bottom:0.5px solid #f0f0f0;text-align:center"
            >
              <span
                style={`${scoreStyle(r.score)};display:inline-flex;align-items:center;justify-content:center;width:28px;height:22px;border-radius:4px;font-weight:600;font-size:13px`}
                >{r.score}</span
              >
            </td>
            <td
              style="padding:7px 8px;border-bottom:0.5px solid #f0f0f0;color:#888;font-size:11px;word-break:break-word"
              >{r.evalReason}</td
            >
          </tr>
          {#if open[i]}
            <tr style="background:#f8f8f6">
              <td
                colspan="5"
                style="padding:14px 16px;border-bottom:1px solid #eee"
              >
                <p
                  style="font-size:10px;font-weight:500;text-transform:uppercase;letter-spacing:0.06em;color:#aaa;margin:0 0 6px"
                >
                  Model response
                </p>
                <pre
                  style="margin:0;white-space:pre-wrap;word-break:break-word;color:#555;font-family:inherit;font-size:12px;line-height:1.6;background:#fff;border:0.5px solid #e8e8e8;border-radius:6px;padding:12px;max-height:400px;overflow-y:auto">{r.response}</pre>
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  </div>
</details>

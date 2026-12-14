import { useState, type ReactNode } from "react";
import { unlock, unlocked } from "./gate.ts";

/** Shows the password form until it's answered, then its children. It
 * stands in front of the home page, where calls are made, and not in front
 * of a call's link, which anyone can join. */
export function Gate({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(unlocked);
  const [password, setPassword] = useState("");
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);

  if (open) return children;
  return (
    <main className="page narrow">
      <h1>Video calls</h1>
      <p>
        Starting calls is in a private beta. Enter the password to continue.
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setChecking(true);
          void unlock(password).then((ok) => {
            setChecking(false);
            setWrong(!ok);
            if (ok) setOpen(true);
          });
        }}
      >
        <input
          type="password"
          placeholder="Password"
          autoComplete="current-password"
          autoCapitalize="none"
          autoFocus
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setWrong(false);
          }}
        />
        <button type="submit" className="primary" disabled={checking}>
          Continue
        </button>
      </form>
      {wrong && <p className="error">That password isn't right.</p>}
    </main>
  );
}

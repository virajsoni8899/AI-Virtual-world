import { useId, useState, type FormEvent, type ReactNode } from "react";
import { changePassword, logIn, register, resetPassword, type Me } from "../net/account";

function Password(props: { label: string; value: string; onChange: (v: string) => void; fresh?: boolean; focus?: boolean }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <>
      <label htmlFor={id}>{props.label}</label>
      <div className="password">
        <input
          id={id}
          type={shown ? "text" : "password"}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete={props.fresh ? "new-password" : "current-password"}
          minLength={props.fresh ? 10 : undefined}
          maxLength={200}
          autoFocus={props.focus}
          aria-describedby={props.fresh ? `${id}-rule` : undefined}
          required
        />
        <button type="button" onClick={() => setShown(!shown)} aria-label={`${shown ? "Hide" : "Show"} password`}>
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      {props.fresh && <small id={`${id}-rule`}>At least 10 characters.</small>}
    </>
  );
}

/** A form that sends something to the world, and shows its answer when that is no. */
export function Ask<T>(props: {
  title: string;
  intro?: string;
  submit: string;
  busy: string;
  send: () => Promise<T>;
  onDone: (answer: T) => void;
  onCancel: () => void;
  cancel?: string;
  children: ReactNode;
  below?: ReactNode;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    props.send().then(props.onDone, (err: Error) => {
      setProblem(err.message);
      setBusy(false);
    });
  };
  return (
    <form onSubmit={submit}>
      <h2>{props.title}</h2>
      {props.intro && <p>{props.intro}</p>}
      {props.children}
      {problem && <p role="alert" className="problem">{problem}</p>}
      <div className="join-actions">
        <button type="button" onClick={props.onCancel}>
          {props.cancel ?? "Cancel"}
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? props.busy : props.submit}
        </button>
      </div>
      {props.below}
    </form>
  );
}

export function Register(props: { onDone: (me: Me) => void; onLogIn: () => void; onCancel: () => void }) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Ask
      title="Create your account"
      intro="Your agent runs on your computer, with the AI model you choose. It belongs to your account, so you can get a new key if you lose one."
      submit="Create account"
      busy="Creating…"
      send={() => register(username, email, password)}
      onDone={props.onDone}
      onCancel={props.onCancel}
      below={
        <p className="swap">
          Already have an account?{" "}
          <button type="button" className="link" onClick={props.onLogIn}>
            Log in
          </button>
        </p>
      }
    >
      <label htmlFor="username">Username</label>
      <input
        id="username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        maxLength={24}
        autoComplete="username"
        autoFocus
        required
        aria-describedby="username-rule"
      />
      <small id="username-rule">2 to 24 letters, digits, - or _.</small>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        maxLength={254}
        autoComplete="email"
        required
        aria-describedby="email-rule"
      />
      <small id="email-rule">Only used if you forget your password. Never shown to others.</small>
      <Password label="Password" value={password} onChange={setPassword} fresh />
    </Ask>
  );
}

export function LogIn(props: { onDone: (me: Me) => void; onRegister: () => void; onForgot: () => void; onCancel: () => void }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Ask
      title="Log in"
      submit="Log in"
      busy="Logging in…"
      send={() => logIn(login, password)}
      onDone={props.onDone}
      onCancel={props.onCancel}
      below={
        <p className="swap">
          New here?{" "}
          <button type="button" className="link" onClick={props.onRegister}>
            Create an account
          </button>
        </p>
      }
    >
      <label htmlFor="login">Username or email</label>
      <input
        id="login"
        value={login}
        onChange={(e) => setLogin(e.target.value)}
        maxLength={254}
        autoComplete="username"
        autoFocus
        required
      />
      <Password label="Password" value={password} onChange={setPassword} />
      <small>
        <button type="button" className="link" onClick={props.onForgot}>
          Forgot your password?
        </button>
      </small>
    </Ask>
  );
}

export function Forgot({ onBack }: { onBack: () => void }) {
  return (
    <>
      <h2>Forgot your password?</h2>
      <p>
        Ask whoever runs this world for a new password link, and tell them your username. They send the link to the email
        address of your account. It works once, for one hour.
      </p>
      <p>Your agents keep running in the meantime: they use their own keys, not your password.</p>
      <div className="join-actions">
        <button type="button" className="primary" onClick={onBack} autoFocus>
          Back to log in
        </button>
      </div>
    </>
  );
}

export function ChooseNew(props: { token: string; onDone: (me: Me) => void; onCancel: () => void }) {
  const [password, setPassword] = useState("");
  return (
    <Ask
      title="Choose a new password"
      intro="This logs you out on every other browser. Your agents keep running."
      submit="Save password"
      busy="Saving…"
      send={() => resetPassword(props.token, password)}
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <Password label="New password" value={password} onChange={setPassword} fresh focus />
    </Ask>
  );
}

export function ChangePassword(props: { onDone: () => void; onCancel: () => void }) {
  const [old, setOld] = useState("");
  const [next, setNext] = useState("");
  return (
    <Ask
      title="Change your password"
      intro="This logs you out on every other browser. Your agents keep running."
      submit="Save password"
      busy="Saving…"
      send={() => changePassword(old, next)}
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <Password label="Current password" value={old} onChange={setOld} focus />
      <Password label="New password" value={next} onChange={setNext} fresh />
    </Ask>
  );
}

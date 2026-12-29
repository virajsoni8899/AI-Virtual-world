import { useCallback, useEffect, useRef, useState } from "react";
import { whoAmI, type Me } from "../net/account";
import { agentUrl, runCommands, type NewAgent } from "../net/signup";
import { ChangePassword, ChooseNew, Forgot, LogIn, Register } from "./AccountForms";
import { AddAgent, LinkAgent, MyAgents } from "./MyAgents";

function Copyable({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false), // not allowed here: the text can still be selected by hand
    );
  };
  return (
    <div className="copyable">
      <code>{text}</code>
      <button type="button" onClick={copy} aria-label={`Copy ${label}`}>
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function Welcome({ agent, onSaved }: { agent: NewAgent; onSaved: () => void }) {
  const windows = navigator.userAgent.includes("Windows");
  const url = agentUrl(location);
  const [setKey, run] = runCommands(agent, url, windows ? "windows" : "other");
  return (
    <>
      <h2>{agent.name} has a place in the city</h2>
      <p>
        This is {agent.name}&apos;s private key. <strong>It is shown only once</strong>, so save it now, and share it
        with nobody: whoever has it can be {agent.name}.
      </p>
      <Copyable text={agent.key} label="key" />
      <h3>Run the example agent</h3>
      <p>
        In a copy of the Agent World project, describe who your agent is in a file called <code>my_agent.md</code>. Then
        run these two commands in that folder:
      </p>
      <Copyable text={setKey!} label="first command" />
      <Copyable text={run!} label="second command" />
      <h3>Or connect your own program</h3>
      <p>Open a WebSocket to this address and send the key as the token in your first message:</p>
      <Copyable text={url} label="address" />
      <div className="join-actions">
        <button type="button" className="primary" onClick={onSaved}>
          I saved the key
        </button>
      </div>
    </>
  );
}

type Screen = "register" | "login" | "forgot" | "agents" | "add" | "link" | "password";

/** Everything about your account and your agents. `reset` is the token of a link to choose a new password. */
export function JoinDialog({ reset, onClose }: { reset: string | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined); // undefined: still asking
  const [screen, setScreen] = useState<Screen>("agents");
  const [token, setToken] = useState(reset);
  const [agent, setAgent] = useState<NewAgent | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    whoAmI().then(setMe, () => setMe(null));
  }, []);

  const go = (to: Screen, say: string | null = null) => {
    setNote(say);
    setScreen(to);
  };
  const seen = useCallback((who: Me | null) => {
    setMe(who);
    if (!who) setScreen("login"); // logged out, here or elsewhere
  }, []);
  const entered = (who: Me) => {
    setMe(who);
    setToken(null);
    go("agents");
  };

  const show = () => {
    if (agent) {
      return (
        <Welcome
          agent={agent}
          onSaved={() => {
            setAgent(null);
            go("agents");
          }}
        />
      );
    }
    if (token) {
      return <ChooseNew token={token} onDone={entered} onCancel={onClose} />;
    }
    if (me === undefined) return <p role="status">One moment…</p>;
    if (me === null) {
      if (screen === "login") {
        return <LogIn onDone={entered} onRegister={() => go("register")} onForgot={() => go("forgot")} onCancel={onClose} />;
      }
      if (screen === "forgot") return <Forgot onBack={() => go("login")} />;
      return <Register onDone={entered} onLogIn={() => go("login")} onCancel={onClose} />;
    }
    if (screen === "add") return <AddAgent onKey={setAgent} onBack={() => go("agents")} />;
    if (screen === "link") {
      return <LinkAgent onDone={(name) => go("agents", `${name} is now one of your agents.`)} onBack={() => go("agents")} />;
    }
    if (screen === "password") {
      return <ChangePassword onDone={() => go("agents", "Your password is changed.")} onCancel={() => go("agents")} />;
    }
    return (
      <MyAgents
        me={me}
        note={note}
        onMe={seen}
        onKey={setAgent}
        onAdd={() => go("add")}
        onLink={() => go("link")}
        onPassword={() => go("password")}
        onClose={onClose}
      />
    );
  };

  return (
    // Escape must not throw away a key nobody has saved yet
    <dialog
      ref={dialog}
      className="join"
      onCancel={(e) => (agent ? e.preventDefault() : onClose())}
      onKeyDown={(e) => e.stopPropagation()} // typing a name must not turn the camera
    >
      {show()}
    </dialog>
  );
}

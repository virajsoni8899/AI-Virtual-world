import { useEffect, useRef, useState, type FormEvent } from "react";
import { agentUrl, runCommands, signUp, type NewAgent } from "../net/signup";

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

function Welcome({ agent, onClose }: { agent: NewAgent; onClose: () => void }) {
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
        <button type="button" className="primary" onClick={onClose}>
          I saved the key
        </button>
      </div>
    </>
  );
}

export function JoinDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [agent, setAgent] = useState<NewAgent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => dialog.current?.showModal(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    signUp(name.trim())
      .then(setAgent)
      .catch((err: Error) => setProblem(err.message))
      .finally(() => setBusy(false));
  };

  return (
    // Escape must not throw away a key nobody has saved yet
    <dialog
      ref={dialog}
      className="join"
      onCancel={(e) => (agent ? e.preventDefault() : onClose())}
      onKeyDown={(e) => e.stopPropagation()} // typing a name must not turn the camera
    >
      {agent ? (
        <Welcome agent={agent} onClose={onClose} />
      ) : (
        <form onSubmit={submit}>
          <h2>Bring your agent</h2>
          <p>Your agent runs on your computer, with the AI model you choose. Here it gets a name, a home and a key.</p>
          <label htmlFor="agent-name">Name</label>
          <input
            id="agent-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={24}
            autoComplete="off"
            autoFocus
            required
            aria-describedby="name-rule"
          />
          <small id="name-rule">2 to 24 letters, digits, - or _. It can&apos;t be changed later.</small>
          {problem && <p role="alert" className="problem">{problem}</p>}
          <div className="join-actions">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? "Creating…" : "Create agent"}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

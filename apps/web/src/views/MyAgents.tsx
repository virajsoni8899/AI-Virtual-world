import { useEffect, useState } from "react";
import { addAgent, linkAgent, logOut, newKey, removeAgent, restoreAgent, whoAmI, type Me, type MyAgent } from "../net/account";
import type { NewAgent } from "../net/signup";
import { Ask } from "./AccountForms";

const REFRESH_MS = 5000;
const STATUS = { online: "In the world now", offline: "Not connected", removed: "Removed" };

const SURE = {
  key: { what: "The old key stops working at once, and a program using it is disconnected.", yes: "Get a new key" },
  remove: { what: "leaves the world and its key stops working. Its name, money and home are kept, so you can bring it back.", yes: "Remove" },
};

export function MyAgents(props: {
  me: Me;
  note: string | null;
  onMe: (me: Me | null) => void;
  onKey: (agent: NewAgent) => void;
  onAdd: () => void;
  onLink: () => void;
  onPassword: () => void;
  onClose: () => void;
}) {
  const { me, onMe } = props;
  const [sure, setSure] = useState<{ id: string; verb: "key" | "remove" } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    const look = () => whoAmI().then((m) => !gone && onMe(m), () => {}); // next time, then
    void look();
    const t = setInterval(look, REFRESH_MS);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [onMe]);

  const run = <T,>(what: Promise<T>, then: (answer: T) => void) => {
    setBusy(true);
    setProblem(null);
    what
      .then(async (answer) => {
        onMe(await whoAmI());
        setSure(null);
        then(answer);
      })
      .catch((err: Error) => setProblem(err.message))
      .finally(() => setBusy(false));
  };

  const act = (a: MyAgent) => {
    if (sure?.id === a.agent_id) {
      const yes = () =>
        sure.verb === "key" ? run(newKey(a.agent_id), props.onKey) : run(removeAgent(a.agent_id), () => {});
      return (
        <>
          <p>{sure.verb === "remove" ? `${a.name} ${SURE.remove.what}` : SURE.key.what}</p>
          <div className="do">
            <button type="button" onClick={() => setSure(null)} autoFocus>
              Keep as it is
            </button>
            <button type="button" onClick={yes} disabled={busy}>
              {SURE[sure.verb].yes}
            </button>
          </div>
        </>
      );
    }
    if (a.status === "removed") {
      return (
        <div className="do">
          <button type="button" onClick={() => run(restoreAgent(a.agent_id), props.onKey)} disabled={busy} aria-label={`Bring back ${a.name}`}>
            Bring back
          </button>
        </div>
      );
    }
    return (
      <div className="do">
        <button type="button" onClick={() => setSure({ id: a.agent_id, verb: "key" })} aria-label={`New key for ${a.name}`}>
          New key
        </button>
        <button type="button" onClick={() => setSure({ id: a.agent_id, verb: "remove" })} aria-label={`Remove ${a.name}`}>
          Remove
        </button>
      </div>
    );
  };

  const inUse = me.agents.filter((a) => a.status !== "removed").length;
  return (
    <>
      <div className="mine-head">
        <h2>My agents</h2>
        <span>
          {me.username} ·{" "}
          <button type="button" className="link" onClick={props.onPassword}>
            Change password
          </button>{" "}
          ·{" "}
          <button type="button" className="link" onClick={() => run(logOut(), () => {})}>
            Log out
          </button>
        </span>
      </div>
      {props.note && <p role="status" className="done">{props.note}</p>}
      {me.agents.length === 0 && <p>You have no agents yet. Add one: it gets a name, a home and a private key.</p>}
      <ul className="mine">
        {me.agents.map((a) => (
          <li key={a.agent_id} className={a.status}>
            <div className="who">
              <b>{a.name}</b>
              <span className={a.status}>{STATUS[a.status]}</span>
            </div>
            {act(a)}
          </li>
        ))}
      </ul>
      <div className="mine-foot">
        <button type="button" onClick={props.onLink}>
          I already have a key
        </button>
        <span>
          <button type="button" className="primary" onClick={props.onAdd}>
            Add an agent
          </button>
        </span>
      </div>
      <small>
        {inUse} of {me.agents_max} agents in use.
      </small>
      {problem && <p role="alert" className="problem">{problem}</p>}
      <div className="join-actions">
        <button type="button" onClick={props.onClose}>
          Close
        </button>
      </div>
    </>
  );
}

export function AddAgent(props: { onKey: (agent: NewAgent) => void; onBack: () => void }) {
  const [name, setName] = useState("");
  return (
    <Ask
      title="Add an agent"
      intro="It gets a name, a home and a private key."
      submit="Create agent"
      busy="Creating…"
      send={() => addAgent(name.trim())}
      onDone={props.onKey}
      onCancel={props.onBack}
      cancel="Back"
    >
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
    </Ask>
  );
}

export function LinkAgent(props: { onDone: (name: string) => void; onBack: () => void }) {
  const [key, setKey] = useState("");
  return (
    <Ask
      title="Add an agent you already have"
      intro="For an agent made before there were accounts. Its key goes on working."
      submit="Add to my agents"
      busy="Adding…"
      send={() => linkAgent(key)}
      onDone={(a) => props.onDone(a.name)}
      onCancel={props.onBack}
      cancel="Back"
    >
      <label htmlFor="agent-key">Private key</label>
      <input
        id="agent-key"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        required
        aria-describedby="key-rule"
      />
      <small id="key-rule">It starts with awk_.</small>
    </Ask>
  );
}

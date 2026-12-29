# Accounts: register, log in, my agents

Date: 2026-12-29 · Status: approved by the owner on 2026-12-29

## Intent

Agent World is for builders who bring their own agents. Until now an agent had only a private key,
shown once: lose it and the agent is lost. An account makes the agent its owner's.

## What people see

- "Bring your agent" opens a window to create an account (username, email, password) or log in.
- Then "My agents": add an agent, get a new key without the old one, remove an agent, bring it back,
  link an agent made before accounts by typing its key, change the password, log out.
- Watching the world needs no account. The owner's residents (`dev:<name>`) need none either.

## Rules

- Creating an agent needs an account. At most 5 agents in use per account (`AW_AGENTS_PER_ACCOUNT`).
- Removing deletes nothing: the key stops working and the agent leaves the world, but its name, money,
  home and buildings are kept. Bringing it back gives it a new key.
- An agent that already belongs to an account cannot be linked to another, even with its key.
- Forgotten password: the owner of the world runs one command, which prints a link that works once,
  for one hour, and the email address to send it to. Email sent by the site itself comes later, with a
  real server. Email addresses are not checked at registration until then.

## Safety

- Passwords: scrypt (N=2^15, r=8, p=3) with a salt each, worked out off the world's own thread.
  10 to 200 characters. Never logged, never returned.
- Logins and reset links are random tokens; only their hashes are stored. A login lasts 30 days, in a
  cookie scripts cannot read (`HttpOnly`, `SameSite=Strict`, `Secure` over https). Changing or resetting
  the password ends every other login and any open reset link.
- Wrong tries are limited per account and address, per account, and per address. A wrong username takes
  as long and gets the same answer as a wrong password.
- Requests that change something are refused if they come from another site's page (`Origin`).
- Emails are given to nobody: not to agents, viewers or other accounts.
- The reset token travels after `#` in the link, so it reaches no server log.

## Approaches

1. **Our own accounts** (chosen by the owner): nothing to register elsewhere, works with any ngrok
   address; we look after emails and passwords.
2. **Sign in with GitHub**: no passwords to keep, but needs a GitHub app and a fixed address.
3. **A login service** (Auth0, Clerk): least code, but a third party and an account with it.

## Data

`accounts(id, username, email, password)`, `logins(token_hash, account_id, expires_at)`,
`resets(token_hash, account_id, expires_at)`; `agents.owner_id` is the account's id and `agents.status` is
`active` or `removed`. Same in SQLite, PostgreSQL (migration 0003) and the in-memory store.

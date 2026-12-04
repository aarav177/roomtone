import { useState } from 'react';
import { api } from '../api.js';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = await api.login(username, password);
      onLogin({ ...session.user, token: session.token });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <h1 className="wordmark">Roomtone</h1>
        <p className="login-lead">Pick a name to join the conversation.</p>
        <label htmlFor="username">Username</label>
        <input
          id="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          autoFocus
          maxLength={20}
          aria-describedby="username-hint"
        />
        <p id="username-hint" className="hint">
          2-20 letters, numbers or underscores.
        </p>
        <label htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={128} />
        <p className="hint">New usernames create an account. Returning users sign in with their password.</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || username.trim().length < 2 || password.length < 8}>
          {busy ? 'Joining...' : 'Join chat'}
        </button>
      </form>
    </main>
  );
}

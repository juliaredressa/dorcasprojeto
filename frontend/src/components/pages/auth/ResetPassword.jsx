import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import PortalLayout from '../../layout/PortalLayout';
import { API_BASE } from '../../../api';
import './Access.css';

function ResetPassword({ activation = false }) {
  const { state } = useLocation();
  const [login, setLogin] = useState(state?.login || '');
  const [code, setCode] = useState('');
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function reset(event) {
    event.preventDefault();
    setError('');
    if (password !== confirmation) {
      setError('A confirmação da senha não confere.');
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError('A senha deve ter no máximo 72 bytes.');
      return;
    }
    setSaving(true);
    try {
      const [id, activationToken] = token.split('.');
      const response = await fetch(`${API_BASE}/login/${activation ? 'ativar-conta' : 'redefinir-senha'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(activation
          ? { id, token: activationToken, senha: password }
          : { login: login.trim(), codigo: code, senha: password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.mensagem || 'Não foi possível redefinir a senha.');
      setCode('');
      setToken('');
      setPassword('');
      setConfirmation('');
      setMessage(data.mensagem);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <PortalLayout active="acesso" contentClassName="management-content access-content">
      <section className="management-heading">
        <p className="home-eyebrow">ACESSO AO SISTEMA</p>
        <h1>{activation ? 'Ativar conta' : 'Redefinir senha'}</h1>
      </section>
      <section className="management-panel">
        <div className="management-panel-heading">
          <div className="management-panel-title">
            <span className="management-panel-icon"><KeyRound size={20} /></span>
            <div><h2>Nova senha</h2><p>{activation ? 'O link de ativação vale por 48 horas.' : 'O código de uso único vale por 15 minutos.'}</p></div>
          </div>
        </div>
        {!activation && !message && state?.message && <p role="status">{state.message}</p>}
        {message ? (
          <p className="management-notice management-notice--success" role="status">{message}</p>
        ) : activation && !/^\d+\.[a-f0-9]{64}$/.test(token) ? (
          <p className="management-notice management-notice--error" role="alert">
            O link é inválido. Procure um administrador.
          </p>
        ) : (
          <form className="access-form" onSubmit={reset}>
            <div className="management-form-grid access-form-grid">
              {!activation && <>
                <label className="management-field" htmlFor="reset-login">
                  Login
                  <input id="reset-login" autoComplete="username" maxLength="100" required
                    value={login} onChange={(event) => setLogin(event.target.value)} />
                </label>
                <label className="management-field" htmlFor="reset-code">
                  Código recebido por e-mail
                  <input id="reset-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength="6" required
                    value={code} onChange={(event) => setCode(event.target.value)} />
                </label>
              </>}
              <label className="management-field" htmlFor="reset-password">
                Nova senha
                <input id="reset-password" type="password" autoComplete="new-password" minLength="8" required
                  value={password} onChange={(event) => setPassword(event.target.value)} />
                <span className="access-field-hint">Mínimo de 8 caracteres; máximo de 72 bytes.</span>
              </label>
              <label className="management-field" htmlFor="reset-confirmation">
                Confirmar nova senha
                <input id="reset-confirmation" type="password" autoComplete="new-password" minLength="8" required
                  value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
              </label>
            </div>
            {error && <p className="management-notice management-notice--error" role="alert">{error}</p>}
            <div className="management-actions">
              <button className="management-button management-button--primary" disabled={saving} type="submit">
                {saving ? 'Salvando...' : activation ? 'Ativar conta' : 'Redefinir senha'}
              </button>
            </div>
          </form>
        )}
        <div className="management-actions"><Link className="management-button management-button--secondary" to="/acesso">Voltar ao login</Link></div>
      </section>
    </PortalLayout>
  );
}

export default ResetPassword;

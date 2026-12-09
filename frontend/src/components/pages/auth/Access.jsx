import { cpfValido } from '../../../utils/cpf';
import { useEffect, useState } from 'react';
import { KeyRound, UserPlus, UserRound } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import PortalLayout from '../../layout/PortalLayout';
import { API_BASE } from '../../../api';
import './Access.css';

const API = `${API_BASE}/login`;

async function request(path, options) {
  const response = await fetch(`${API}${path}`, {
    credentials: 'include',
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.mensagem || 'Não foi possível concluir a operação.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function Access() {
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [form, setForm] = useState({ login: '', senha: '' });
  const [registration, setRegistration] = useState({
    nome: '',
    cpf: '',
    email: '',
    telefone: '',
    login: '',
  });
  const [registering, setRegistering] = useState(false);
  const [recoveringPassword, setRecoveringPassword] = useState(false);
  const [recovery, setRecovery] = useState({ login: '', email: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    request('/verificar')
      .then((data) => {
        if (active && data.logado) setUser(data.usuario);
      })
      .catch((requestError) => {
        if (requestError.status !== 401) {
          if (active) setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function signIn(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const data = await request('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setUser(data.usuario);
      setForm({ login: '', senha: '' });
      const destination = location.state?.from || '/';
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function startRegistration() {
    setError('');
    setMessage('');
    setRegistering(true);
  }

  async function register(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!cpfValido(registration.cpf)) {
      setError('Informe um CPF válido.');
      return;
    }
    setSaving(true);
    try {
      const data = await request('/cadastro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(registration),
      });
      setForm({ login: registration.login, senha: '' });
      setRegistration({ nome: '', cpf: '', email: '', telefone: '', login: '' });
      setRegistering(false);
      setMessage(data.mensagem);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function showLogin() {
    setRegistering(false);
    setRecoveringPassword(false);
    setError('');
    setMessage('');
  }

  async function recoverPassword(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setSaving(true);
    try {
      const data = await request('/recuperar-senha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recovery),
      });
      navigate('/redefinir-senha', { state: { login: recovery.login, message: data.mensagem } });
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
        <h1>{user ? 'Minha conta' : 'Entrar'}</h1>
        <p>{user ? `Sessão iniciada como ${user.nome}.` : 'Acesse sua conta ou cadastre um novo acesso ao sistema.'}</p>
      </section>

      {loading ? (
        <section className="management-panel"><p className="management-empty">Verificando sessão...</p></section>
      ) : user ? (
        <section className="management-panel">
          <div className="management-panel-heading">
            <div className="management-panel-title">
              <span className="management-panel-icon"><UserRound size={20} /></span>
              <div><h2>Sessão ativa</h2><p>Você está conectado como {user.nome}.</p></div>
            </div>
          </div>
          <p className="management-empty">Use o menu da sua conta no cabeçalho para trocar a senha ou sair do sistema.</p>
        </section>
      ) : recoveringPassword ? (
        <section className="management-panel">
          <div className="management-panel-heading">
            <div className="management-panel-title">
              <span className="management-panel-icon"><KeyRound size={20} /></span>
              <div><h2>Recuperar senha</h2><p>Informe seu login e o e-mail cadastrado na sua ficha de colaborador.</p></div>
            </div>
          </div>
          <form className="access-form" onSubmit={recoverPassword}>
            <div className="management-form-grid access-form-grid">
              <label className="management-field" htmlFor="recovery-login">
                Login
                <input id="recovery-login" autoComplete="username" maxLength="100" required
                  value={recovery.login} onChange={(event) => setRecovery((current) => ({ ...current, login: event.target.value }))} />
              </label>
              <label className="management-field" htmlFor="recovery-email">
                E-mail do colaborador
                <input id="recovery-email" type="email" autoComplete="email" maxLength="150" required
                  value={recovery.email} onChange={(event) => setRecovery((current) => ({ ...current, email: event.target.value }))} />
              </label>
            </div>
            <div className="management-actions">
              <button className="management-button management-button--primary" disabled={saving} type="submit">
                {saving ? 'Enviando...' : 'Solicitar recuperação'}
              </button>
              <button className="management-button management-button--secondary" disabled={saving} onClick={showLogin} type="button">
                Voltar ao login
              </button>
            </div>
          </form>
        </section>
      ) : registering ? (
        <section className="management-panel">
          <div className="management-panel-heading">
            <div className="management-panel-title">
              <span className="management-panel-icon"><UserPlus size={20} /></span>
              <div><h2>Solicitar acesso</h2><p>Envie seus dados para análise. Se aprovado, você receberá um link para criar sua senha.</p></div>
            </div>
          </div>
          <form className="access-form" onSubmit={register}>
            <div className="management-form-grid access-form-grid access-form-grid--registration">
              <label className="management-field" htmlFor="registration-name">
                Nome completo
                <input id="registration-name" autoComplete="name" maxLength="150" required
                  value={registration.nome} onChange={(event) => setRegistration((current) => ({ ...current, nome: event.target.value }))} />
              </label>
              <label className="management-field" htmlFor="registration-cpf">
                CPF
                <input id="registration-cpf" inputMode="numeric" maxLength="14" required
                  value={registration.cpf} onChange={(event) => setRegistration((current) => ({ ...current, cpf: event.target.value }))} />
              </label>
              <label className="management-field" htmlFor="registration-email">
                E-mail
                <input id="registration-email" type="email" autoComplete="email" maxLength="150" required
                  value={registration.email} onChange={(event) => setRegistration((current) => ({ ...current, email: event.target.value }))} />
              </label>
              <label className="management-field" htmlFor="registration-phone">
                Telefone (opcional)
                <input id="registration-phone" type="tel" autoComplete="tel" maxLength="20"
                  value={registration.telefone} onChange={(event) => setRegistration((current) => ({ ...current, telefone: event.target.value }))} />
              </label>
              <label className="management-field" htmlFor="new-account-login">
                Login
                <input
                  id="new-account-login"
                  autoComplete="username"
                  maxLength="100"
                  required
                  value={registration.login}
                  onChange={(event) => setRegistration((current) => ({ ...current, login: event.target.value }))}
                />
              </label>
            </div>
            <div className="management-actions">
              <button className="management-button management-button--primary" disabled={saving} type="submit">
                {saving ? 'Enviando...' : 'Enviar solicitação'}
              </button>
              <button className="management-button management-button--secondary" disabled={saving} onClick={showLogin} type="button">
                Voltar ao login
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section className="management-panel">
          <div className="management-panel-heading">
            <div className="management-panel-title">
              <span className="management-panel-icon"><UserRound size={20} /></span>
              <div><h2>Entrar na conta</h2><p>Informe seu login e sua senha.</p></div>
            </div>
          </div>
          <form className="access-form" onSubmit={signIn}>
            <div className="management-form-grid access-form-grid">
              <label className="management-field" htmlFor="account-login">
                Login
                <input id="account-login" autoComplete="username" required value={form.login} onChange={(event) => setForm((current) => ({ ...current, login: event.target.value }))} />
              </label>
              <label className="management-field" htmlFor="account-password">
                Senha
                <input id="account-password" autoComplete="current-password" required type="password" value={form.senha} onChange={(event) => setForm((current) => ({ ...current, senha: event.target.value }))} />
              </label>
            </div>
            <div className="management-actions">
              <button className="management-button management-button--primary" disabled={saving} type="submit">{saving ? 'Entrando...' : 'Entrar'}</button>
              <button className="management-button management-button--secondary" disabled={saving} onClick={startRegistration} type="button">
                Solicitar acesso
              </button>
            </div>
          </form>
          <button
            className="access-forgot-link"
            disabled={saving}
            onClick={() => {
              setError('');
              setMessage('');
              setRecoveringPassword(true);
            }}
            type="button"
          >
            Esqueci minha senha
          </button>
        </section>
      )}

      {error && <p aria-live="polite" className="management-notice management-notice--error">{error}</p>}
      {message && <p aria-live="polite" className="management-notice management-notice--success">{message}</p>}
    </PortalLayout>
  );
}

export default Access;

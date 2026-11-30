import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import PortalLayout from '../../layout/PortalLayout';
import { API_BASE } from '../../../api';
import './RegistrationRequests.css';

const API = `${API_BASE}/solicitacoes-cadastro`;
const statuses = {
  PENDENTE: 'Aguardando análise',
  APROVADO: 'Aprovado · aguardando ativação',
  REJEITADO: 'Rejeitado',
  ATIVADO: 'Conta ativada',
};
const emailStatuses = {
  PENDENTE: 'E-mail pendente; nova tentativa automática',
  ENVIANDO: 'Enviando e-mail',
  ENVIADO: 'E-mail aceito pelo serviço de envio',
  FALHA: 'Envio não concluído; solicite o reenvio',
};
const roles = ['Administrador(a)', 'Assistente social', 'Auxiliar administrativo(a)', 'Coordenador(a)',
  'Educador(a) social', 'Psicólogo(a)', 'Recepcionista', 'Outro'];
const emptyApproval = { vinculo: '', id_funcionario: '', cargo: '', matricula: '', data_admissao: '' };

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, { credentials: 'include', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.mensagem || 'Não foi possível concluir a operação.');
  return data;
}

function RegistrationRequests() {
  const [requests, setRequests] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [selected, setSelected] = useState(null);
  const [approval, setApproval] = useState(emptyApproval);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([request('/'), request('/colaboradores')])
      .then(([requestsData, employeesData]) => {
        if (active) {
          setRequests(requestsData);
          setEmployees(employeesData);
        }
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function refresh() {
    const [requestsData, employeesData] = await Promise.all([request('/'), request('/colaboradores')]);
    setRequests(requestsData);
    setEmployees(employeesData);
  }

  async function perform(id, path, body) {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await request(`/${id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setSelected(null);
      setApproval(emptyApproval);
      setMessage(result.mensagem);
      try {
        await refresh();
      } catch (refreshError) {
        setError(`Operação registrada, mas não foi possível atualizar a lista: ${refreshError.message}`);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function reject(item) {
    if (window.confirm(`Rejeitar a solicitação de ${item.nome}?`)) {
      perform(item.id_solicitacao, 'decisao', { decisao: 'rejeitar' });
    }
  }

  function resend(item) {
    const warning = item.status === 'APROVADO'
      ? 'Reenviar a notificação? Um novo link será criado e o anterior deixará de funcionar.'
      : 'Reenviar a notificação de rejeição?';
    if (window.confirm(warning)) perform(item.id_solicitacao, 'reenviar', {});
  }

  return (
    <PortalLayout active="solicitacoes" contentClassName="management-content">
      <header className="management-heading">
        <p className="home-eyebrow">ADMINISTRAÇÃO</p>
        <h1>Solicitações de acesso</h1>
        <p>Confira a identidade e os dados de cada pessoa antes de aprovar ou rejeitar.</p>
      </header>
      <section className="management-panel">
        <div className="management-panel-heading">
          <div className="management-panel-title">
            <span className="management-panel-icon"><ClipboardCheck size={19} /></span>
            <div><h2>Solicitações recebidas</h2><p>Apenas administradores podem decidir e consultar esta lista.</p></div>
          </div>
          <span className="management-count">{requests.filter((item) => item.status === 'PENDENTE').length} pendente(s)</span>
        </div>
        {loading && <p className="management-empty" role="status">Carregando solicitações...</p>}
        {!loading && requests.length === 0 && !error && <p className="management-empty">Nenhuma solicitação recebida.</p>}
        {error && <p className="management-notice management-notice--error" role="alert">{error}</p>}
        {message && <p className="management-notice management-notice--success" role="status">{message}</p>}
        {requests.map((item) => (
          <section className="registration-request" key={item.id_solicitacao} aria-labelledby={`request-${item.id_solicitacao}`}>
            <div className="management-panel-heading">
              <div>
                <h2 id={`request-${item.id_solicitacao}`}>{item.nome}</h2>
                <p>Solicitada em {new Date(item.criada_em).toLocaleString('pt-BR')} · {statuses[item.status]}</p>
              </div>
              <span className="management-status">{statuses[item.status]}</span>
            </div>
            <dl className="registration-details">
              <div><dt>CPF</dt><dd>{item.cpf}</dd></div>
              <div><dt>E-mail</dt><dd>{item.email}</dd></div>
              <div><dt>Telefone</dt><dd>{item.telefone || 'Não informado'}</dd></div>
              <div><dt>Login solicitado</dt><dd>{item.login}</dd></div>
            </dl>
            {item.email_status && <p className="registration-email-status">{emailStatuses[item.email_status]}{item.email_tentativas > 0 ? ` · ${item.email_tentativas} tentativa(s)` : ''}</p>}
            {item.status === 'PENDENTE' && (
              <div className="management-actions">
                <button className="management-button management-button--primary" disabled={saving}
                  onClick={() => { setSelected(item.id_solicitacao); setApproval(emptyApproval); setError(''); setMessage(''); }} type="button">Aprovar</button>
                <button className="management-button management-button--secondary" disabled={saving}
                  onClick={() => reject(item)} type="button">Rejeitar</button>
              </div>
            )}
            {['APROVADO', 'REJEITADO'].includes(item.status) && (
              <div className="management-actions">
                <button className="management-button management-button--secondary" disabled={saving}
                  onClick={() => resend(item)} type="button">Reenviar e-mail</button>
              </div>
            )}
            {selected === item.id_solicitacao && item.status === 'PENDENTE' && (
              <form className="registration-approval" onSubmit={(event) => {
                event.preventDefault();
                perform(item.id_solicitacao, 'decisao', { decisao: 'aprovar', ...approval });
              }}>
                <h3>Vincular colaborador</h3>
                <p>Para vínculo existente, o CPF e o e-mail devem coincidir com o cadastro. A aprovação não concede perfil administrador.</p>
                <div className="management-form-grid">
                  <label className="management-field">
                    Tipo de vínculo
                    <select required value={approval.vinculo} onChange={(event) => setApproval({ ...emptyApproval, vinculo: event.target.value })}>
                      <option value="">Selecione</option>
                      <option value="existente">Colaborador existente</option>
                      <option value="novo">Criar colaborador</option>
                    </select>
                  </label>
                  {approval.vinculo === 'existente' && (
                    <label className="management-field">
                      Colaborador sem conta
                      <select required value={approval.id_funcionario}
                        onChange={(event) => setApproval((current) => ({ ...current, id_funcionario: event.target.value }))}>
                        <option value="">Selecione</option>
                        {employees.map((employee) => (
                          <option key={employee.id_pessoa} value={employee.id_pessoa}>
                            {employee.nome} · CPF {employee.cpf} · {employee.email || 'sem e-mail'}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {approval.vinculo === 'novo' && (
                    <>
                      <label className="management-field">Cargo
                        <select required value={approval.cargo} onChange={(event) => setApproval((current) => ({ ...current, cargo: event.target.value }))}>
                          <option value="">Selecione</option>
                          {roles.map((role) => <option key={role} value={role}>{role}</option>)}
                        </select>
                      </label>
                      <label className="management-field">Matrícula
                        <input required maxLength="30" value={approval.matricula} onChange={(event) => setApproval((current) => ({ ...current, matricula: event.target.value }))} />
                      </label>
                      <label className="management-field">Data de admissão
                        <input required type="date" value={approval.data_admissao} onChange={(event) => setApproval((current) => ({ ...current, data_admissao: event.target.value }))} />
                      </label>
                    </>
                  )}
                </div>
                <div className="management-actions">
                  <button className="management-button management-button--primary" disabled={saving} type="submit">{saving ? 'Salvando...' : 'Confirmar aprovação'}</button>
                  <button className="management-button management-button--secondary" disabled={saving} onClick={() => setSelected(null)} type="button">Cancelar</button>
                </div>
              </form>
            )}
          </section>
        ))}
      </section>
    </PortalLayout>
  );
}

export default RegistrationRequests;

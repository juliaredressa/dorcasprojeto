import { useEffect, useRef, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import PortalLayout from '../../layout/PortalLayout';
import { isAssistenteSocial } from '../../../accessControl';
import { API_BASE } from '../../../api';
import './Relatorios.css';

const reports = {
  'partos-proximos': 'Partos próximos',
  estoque: 'Estoque',
  'historico-doacoes': 'Histórico de doações',
};

const stockStatuses = {
  SEM_ESTOQUE: 'Sem estoque',
  ABAIXO_MINIMO: 'Abaixo do mínimo',
  ADEQUADO: 'Adequado',
};

function formatDate(value) {
  if (!value) return '—';
  return String(value).slice(0, 10).split('-').reverse().join('/');
}

function Table({ headers, rows }) {
  if (!rows.length) return <p className="management-empty">Nenhum registro encontrado para este relatório.</p>;

  return (
    <div className="management-table-wrap">
      <table className="management-table">
        <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>
          {rows.map(({ id, cells }) => (
            <tr key={id}>{cells.map((cell, index) => <td key={headers[index]}>{cell ?? '—'}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Relatorios() {
  const { user } = useOutletContext();
  const social = isAssistenteSocial(user);
  const [type, setType] = useState('partos-proximos');
  const [days, setDays] = useState('30');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  async function loadReport(page = 1, filters = null) {
    const params = new URLSearchParams();
    if (type === 'partos-proximos') params.set('dias', days);
    if (type === 'historico-doacoes') {
      const start = filters ? filters.data_inicio : startDate;
      const end = filters ? filters.data_fim : endDate;
      if (start && end && start > end) {
        setResult(null);
        setError('A data inicial não pode ser posterior à data final.');
        return;
      }
      if (start) params.set('data_inicio', start);
      if (end) params.set('data_fim', end);
      params.set('pagina', String(page));
    }

    controller.current = new AbortController();
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const response = await fetch(`${API_BASE}/relatorios/${type}?${params}`, {
        credentials: 'include',
        signal: controller.current.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.erro || data.mensagem || 'Não foi possível emitir o relatório.');
      const valid = type === 'partos-proximos' ? Array.isArray(data.partos)
        : type === 'estoque' ? Array.isArray(data.itens) && data.resumo
          : Array.isArray(data.doacoes) && data.paginacao && data.filtros;
      if (!valid) throw new Error('A resposta do relatório está inválida.');
      setResult(data);
    } catch (requestError) {
      if (requestError.name !== 'AbortError') setError(requestError.message);
    } finally {
      if (!controller.current.signal.aborted) setLoading(false);
    }
  }

  function changeType(event) {
    setType(event.target.value);
    setResult(null);
    setError('');
  }

  let headers = [];
  let rows = [];
  if (result && type === 'partos-proximos') {
    headers = ['Gestante', 'Telefone', 'Data prevista', 'Dias até o parto', 'Vulnerabilidade'];
    rows = result.partos.map((parto) => ({
      id: parto.id_gestante,
      cells: [parto.nome_gestante, parto.telefone || '—', formatDate(parto.dpp), parto.dias_para_parto, parto.grau_vulnerabilidade],
    }));
  } else if (result && type === 'estoque') {
    headers = ['Item', 'Categoria', 'Tamanho', 'Unidade', 'Saldo', 'Mínimo', 'Local', 'Situação'];
    rows = result.itens.map((item) => ({
      id: item.id_item,
      cells: [item.nome_item, item.nome_categoria, item.tamanho || '—', item.unidade_medida, item.quantidade_atual,
        item.quantidade_minima, item.local_armazenamento || '—', stockStatuses[item.situacao] || item.situacao],
    }));
  } else if (result && type === 'historico-doacoes') {
    headers = ['Nº', 'Data', 'Doador', 'Colaborador', 'Evento', 'Itens'];
    rows = result.doacoes.map((doacao) => ({
      id: doacao.id_doacao,
      cells: [doacao.id_doacao, formatDate(doacao.data_doacao), doacao.nome_doador || 'Não informado',
        doacao.nome_funcionario, doacao.nome_evento || '—',
        doacao.itens.length ? (
          <ul className="management-table-items">
            {doacao.itens.map((item) => <li key={item.id_item}>{item.nome_item}: {item.quantidade}</li>)}
          </ul>
        ) : 'Nenhum item'],
    }));
  }

  return (
    <PortalLayout active="relatorios" contentClassName="management-content reports-content">
      <div className="management-heading reports-controls">
        <p className="home-eyebrow">INFORMAÇÕES E ACOMPANHAMENTO</p>
        <h1>Relatórios</h1>
        <p>Consulte e imprima informações para apoiar o acompanhamento das atividades.</p>
      </div>

      <section className="management-panel reports-controls" aria-labelledby="report-filter-title">
        <div className="management-panel-heading">
          <div className="management-panel-title">
            <span className="management-panel-icon"><FileText size={19} /></span>
            <div><h2 id="report-filter-title">Emitir relatório</h2><p>Escolha o relatório e informe os filtros desejados.</p></div>
          </div>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); loadReport(); }}>
          <div className="management-form-grid">
            <label className="management-field">
              Tipo de relatório
              <select value={type} onChange={changeType} disabled={loading}>
                <option value="partos-proximos">{reports['partos-proximos']}</option>
                {!social && <option value="estoque">{reports.estoque}</option>}
                {!social && <option value="historico-doacoes">{reports['historico-doacoes']}</option>}
              </select>
            </label>
            {type === 'partos-proximos' && (
              <label className="management-field">
                Próximos dias (0 a 365)
                <input type="number" min="0" max="365" step="1" required value={days}
                  disabled={loading} onChange={(event) => setDays(event.target.value)} />
              </label>
            )}
            {type === 'historico-doacoes' && (
              <>
                <label className="management-field">
                  Data inicial
                  <input type="date" value={startDate} disabled={loading} onChange={(event) => setStartDate(event.target.value)} />
                </label>
                <label className="management-field">
                  Data final
                  <input type="date" value={endDate} disabled={loading} onChange={(event) => setEndDate(event.target.value)} />
                </label>
              </>
            )}
          </div>
          <div className="management-actions">
            <button className="management-button management-button--primary" disabled={loading} type="submit">
              <FileText size={15} /> {loading ? 'Emitindo...' : 'Emitir relatório'}
            </button>
          </div>
        </form>
        {error && <p className="management-notice management-notice--error" role="alert">{error}</p>}
      </section>

      {result && (
        <section className="management-panel reports-result" aria-labelledby="report-result-title">
          <div className="management-panel-heading">
            <div>
              <h2 id="report-result-title">Relatório de {reports[type]}</h2>
              <p>Gerado em {new Date(result.gerado_em).toLocaleString('pt-BR')}</p>
            </div>
            <button className="management-button management-button--secondary reports-controls" onClick={() => window.print()} type="button">
              <Printer size={15} /> Imprimir
            </button>
          </div>
          {type === 'partos-proximos' && <p className="reports-summary">Próximos {result.dias} dias · {result.quantidade} gestante(s)</p>}
          {type === 'estoque' && (
            <p className="reports-summary">
              Total: {result.resumo.total_itens} · Sem estoque: {result.resumo.itens_sem_estoque} · Abaixo do mínimo: {result.resumo.itens_abaixo_minimo} · Adequados: {result.resumo.itens_adequados}
            </p>
          )}
          {type === 'historico-doacoes' && (
            <p className="reports-summary">
              Período: {result.filtros.data_inicio ? formatDate(result.filtros.data_inicio) : 'sem data inicial'} a {result.filtros.data_fim ? formatDate(result.filtros.data_fim) : 'sem data final'} · {result.paginacao.total} doação(ões) · Página {result.paginacao.pagina} de {Math.max(result.paginacao.total_paginas, 1)}
            </p>
          )}
          <Table headers={headers} rows={rows} />
          {type === 'historico-doacoes' && result.paginacao.total_paginas > 1 && (
            <div className="management-actions reports-controls">
              <button className="management-button management-button--secondary" type="button"
                disabled={loading || result.paginacao.pagina <= 1}
                onClick={() => loadReport(result.paginacao.pagina - 1, result.filtros)}>Anterior</button>
              <button className="management-button management-button--secondary" type="button"
                disabled={loading || result.paginacao.pagina >= result.paginacao.total_paginas}
                onClick={() => loadReport(result.paginacao.pagina + 1, result.filtros)}>Próxima</button>
              <span className="reports-pagination-note">A impressão contém somente a página exibida.</span>
            </div>
          )}
        </section>
      )}
      {loading && <p className="management-empty" role="status">Carregando relatório...</p>}
    </PortalLayout>
  );
}

export default Relatorios;

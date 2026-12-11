const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { cpfValido } = require('../src/utils/cpf');

const validos = ['52998224725', '529.982.247-25', '11144477735', '01234567890', ' 529.982.247-25 '];
const invalidos = [undefined, null, 52998224725, {}, [], '', ' ', '123', '529982247250', '52998224724', '52998224715', 'abc52998224725', '529-982-247-25', ...Array.from({length:10}, (_,i)=>String(i).repeat(11))];

test('regras de CPF aceitam formatos válidos e rejeitam tipos, sequências e verificadores inválidos', () => {
 for (const cpf of validos) assert.equal(cpfValido(cpf), true, String(cpf));
 for (const cpf of invalidos) assert.equal(cpfValido(cpf), false, String(cpf));
});

test('front-end e back-end aplicam as mesmas regras', async () => {
 const frontend = await import(pathToFileURL(path.resolve(__dirname, '../../frontend/src/utils/cpf.js')).href);
 for (const cpf of [...validos,...invalidos]) assert.equal(frontend.cpfValido(cpf), cpfValido(cpf), String(cpf));
});

// Substitui somente o módulo de banco neste processo de teste.
// Não acessa MySQL: verifica que POST e PUT bloqueiam antes de iniciar transação.
const dbPath = require.resolve('../src/db');
let transacoes = 0;
const gravacoes = [];
const conexao = {
 async beginTransaction(){transacoes++;},
 async query(sql, valores){
  gravacoes.push({sql,valores});
  if(sql.includes('SELECT')) return [[{id_pessoa:99}]];
  return [{insertId:99, affectedRows:1}];
 },
 async commit(){}, async rollback(){}, release(){}
};
require.cache[dbPath] = {id:dbPath,filename:dbPath,loaded:true,exports:{promise:()=>({getConnection:async()=>conexao})}};
const controller = require('../src/controllers/gestanteController');
const body = {nome:'Gestante de teste',cpf:'529.982.247-25',dpp:'2027-05-01',grau_vulnerabilidade:3,data_cadastro:'2026-11-17',situacao:'ATIVA',sexo_bebe:'NAO_INFORMADO'};
function resposta(){return {statusCode:200,status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;}};}

test('cadastro e edição recusam CPF inválido sem acessar o banco', async () => {
 for(const acao of ['cadastrarGestante','atualizarGestante']){
  for(const cpf of invalidos){
   const antes=transacoes;const res=resposta();
   await controller[acao]({body:{...body,cpf},params:{id:'99'}},res);
   assert.equal(res.statusCode,400,`${acao}: ${String(cpf)}`);
   assert.equal(transacoes,antes,'não deve abrir conexão/transação para CPF inválido');
  }
 }
});

test('CPF válido mantém fluxo de cadastro e edição, inclusive resposta 409 para duplicidade', async () => {
 for(const [acao,status] of [['cadastrarGestante',201],['atualizarGestante',200]]){
  gravacoes.length=0;const res=resposta();await controller[acao]({body,params:{id:'99'}},res);
  assert.equal(res.statusCode,status);assert.ok(gravacoes.some(q=>q.valores.includes("52998224725")));
 }
 const original = conexao.query;
 const oldError = console.error;
 try {
  conexao.query=async()=>{throw Object.assign(new Error('duplicado'),{code:'ER_DUP_ENTRY'});};
  console.error=()=>{};
  for(const acao of ['cadastrarGestante','atualizarGestante']){
   const res=resposta();await controller[acao]({body,params:{id:'99'}},res);
   assert.equal(res.statusCode,409);assert.match(res.body.erro,/Já existe/);
  }
 } finally {conexao.query=original;console.error=oldError;}
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/database');
let queries = [];
require.cache[dbPath] = {id:dbPath,filename:dbPath,loaded:true,exports:{query(sql, values, cb){queries.push({sql,values});cb(null,sql.includes('SELECT')?[{id_pessoa:1}]:{affectedRows:1});}}};
const controller = require('../src/controllers/filaPrioridadeController');
const body = {posicao_fila:1,data_calculo:'2026-11-30',id_gestante:1};
function run(action, changes={}, id='1') {
 const res={statusCode:200,status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;}};
 queries=[];controller[action]({body:{...body,...changes},params:{id}},res);return res;
}
test('fila recusa posições inválidas antes de consultar o banco',()=>{
 for(const action of ['adicionarFila','atualizarFila']) for(const posicao_fila of [-1,0,1.5,'1.5',true,'',null,{},2147483648]){
  assert.equal(run(action,{posicao_fila}).statusCode,400);assert.equal(queries.length,0);
 }
});
test('fila recusa datas inexistentes e identificadores inválidos',()=>{
 for(const action of ['adicionarFila','atualizarFila']) for(const data_calculo of ['2026-02-30','2026-13-01','30/11/2026','',null]){
  assert.equal(run(action,{data_calculo}).statusCode,400);assert.equal(queries.length,0);
 }
 for(const id_gestante of [0,-1,1.5,true,{}]){assert.equal(run('adicionarFila',{id_gestante}).statusCode,400);assert.equal(queries.length,0);}
 assert.equal(run('atualizarFila',{},'-1').statusCode,400);assert.equal(queries.length,0);
});
test('fila mantém cadastro e edição válidos',()=>{
 assert.equal(run('adicionarFila').statusCode,201);assert.equal(queries.length,2);
 assert.equal(run('atualizarFila',{posicao_fila:'2'}).statusCode,200);assert.equal(queries.length,1);
});

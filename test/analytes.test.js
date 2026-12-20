// Справочник: сокращения лабораторий должны находить свой показатель.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ANALYTES } from '../src/analytes.js';
import { matchAnalyte } from '../src/normalize.js';

const match = (name) => matchAnalyte(name).analyte?.id ?? null;

test('идентификаторы показателей уникальны', () => {
  const ids = ANALYTES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('у каждого показателя есть синонимы и единица', () => {
  for (const analyte of ANALYTES) {
    assert.ok(Array.isArray(analyte.synonyms) && analyte.synonyms.length > 0, `${analyte.id}: нет синонимов`);
    assert.ok(typeof analyte.unit === 'string', `${analyte.id}: нет единицы`);
  }
});

test('латинские сокращения общего анализа крови', () => {
  assert.equal(match('HGB'), 'hgb');
  assert.equal(match('Hb'), 'hgb');
  assert.equal(match('RBC'), 'rbc');
  assert.equal(match('WBC'), 'wbc');
  assert.equal(match('PLT'), 'plt');
  assert.equal(match('HCT'), 'hct');
  assert.equal(match('MCV'), 'mcv');
  assert.equal(match('RDW-CV'), 'rdw_cv');
});

test('сокращения лейкоцитарной формулы', () => {
  assert.equal(match('Нейтрофилы, %'), 'neut');
  assert.equal(match('П/я'), 'neut_band');
  assert.equal(match('С/я'), 'neut');
  assert.equal(match('Лимфоциты, %'), 'lymph');
  assert.equal(match('Эозинофилы'), 'eos');
  assert.equal(match('Базофилы'), 'bas');
});

test('биохимия и гормоны по сокращениям', () => {
  assert.equal(match('АЛТ'), 'alt');
  assert.equal(match('ALT'), 'alt');
  assert.equal(match('АСТ'), 'ast');
  assert.equal(match('ГГТ'), 'ggt');
  assert.equal(match('ЩФ'), 'alp');
  assert.equal(match('СРБ'), 'crp');
  assert.equal(match('CRP'), 'crp');
  assert.equal(match('ТТГ'), 'tsh');
  assert.equal(match('TSH'), 'tsh');
  assert.equal(match('Т4 свободный'), 'ft4');
  assert.equal(match('Т3 свободный'), 'ft3');
  assert.equal(match('25-OH витамин D'), 'vitd');
  assert.equal(match('HbA1c'), 'hba1c');
  assert.equal(match('ЛПНП'), 'ldl');
  assert.equal(match('ЛПВП'), 'hdl');
  assert.equal(match('ТГ'), 'tg');
  assert.equal(match('Мочевая кислота'), 'ua');
});

test('новые показатели из справочника', () => {
  assert.equal(match('Ретикулоциты'), 'retic');
  assert.equal(match('Фолиевая кислота'), 'folate');
  assert.equal(match('Гомоцистеин'), 'hcy');
  assert.equal(match('Инсулин'), 'insulin');
  assert.equal(match('С-пептид'), 'c_peptide');
  assert.equal(match('АЧТВ'), 'aptt');
  assert.equal(match('МНО'), 'inr');
  assert.equal(match('Фибриноген'), 'fibrinogen');
  assert.equal(match('D-димер'), 'd_dimer');
  assert.equal(match('Анти-ТПО'), 'at_tpo');
  assert.equal(match('Эстрадиол'), 'estradiol');
  assert.equal(match('Пролактин'), 'prolactin');
  assert.equal(match('ПСА'), 'psa');
  assert.equal(match('ЛДГ'), 'ldh');
  assert.equal(match('КФК'), 'ck');
});

test('похожие названия не путаются', () => {
  assert.equal(match('Общий белок'), 'tp');
  assert.equal(match('Билирубин прямой'), 'bil_direct');
  assert.equal(match('Билирубин общий'), 'bil');
  assert.equal(match('Т4 свободный'), 'ft4');
  assert.equal(match('Т3 общий'), 't3');
  assert.equal(match('Мочевина'), 'urea');
  assert.equal(match('Мочевая кислота'), 'ua');
});

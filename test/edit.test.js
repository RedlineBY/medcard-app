import assert from 'node:assert/strict';
import test from 'node:test';

import { applyValueEdit } from '../src/edit.js';

const vitd = {
  analyteId: 'vitd',
  valueText: '28',
  valueNum: 28,
  valueCanonical: 28,
  unitRaw: 'нг/мл',
  unitCanonical: 'нг/мл',
  refKind: 'range',
  refLow: 30,
  refHigh: 100,
  flag: 'low',
  source: 'ocr',
  editedByUser: false,
};

test('без правки значение не трогаем', () => {
  assert.equal(applyValueEdit(vitd, '28'), vitd);
  assert.equal(applyValueEdit(vitd, ' 28 '), vitd);
});

test('правка меняет текст, число, каноническое значение и флаг вместе', () => {
  const edited = applyValueEdit(vitd, '40');
  assert.equal(edited.valueNum, 40);
  assert.equal(edited.valueCanonical, 40);
  assert.equal(edited.flag, 'normal');
  assert.equal(edited.source, 'manual');
  assert.equal(edited.editedByUser, true);
});

test('правка выше нормы даёт флаг high', () => {
  const edited = applyValueEdit(vitd, '140');
  assert.equal(edited.flag, 'high');
});

test('значение с запятой разбирается как число', () => {
  const edited = applyValueEdit(vitd, '35,5');
  assert.equal(edited.valueNum, 35.5);
  assert.equal(edited.flag, 'normal');
});

test('нечисловой ввод не превращается в норму', () => {
  const edited = applyValueEdit(vitd, 'около 30');
  assert.equal(edited.valueNum, null);
  assert.equal(edited.flag, 'unknown');
});

test('неизвестный показатель после правки остаётся без флага', () => {
  const unknown = { ...vitd, analyteId: null, flag: 'unknown' };
  const edited = applyValueEdit(unknown, '48');
  assert.equal(edited.valueNum, 48);
  assert.equal(edited.flag, 'unknown');
  assert.equal(edited.valueCanonical, null);
});

test('значение меньше нормы по референсу «< 15»', () => {
  const esr = {
    analyteId: 'esr', valueText: '22', valueNum: 22, valueCanonical: 22,
    unitRaw: 'мм/ч', unitCanonical: 'мм/ч', refKind: 'max', refLow: null, refHigh: 15,
    flag: 'high', source: 'ocr', editedByUser: false,
  };
  assert.equal(applyValueEdit(esr, '8').flag, 'normal');
  assert.equal(applyValueEdit(esr, '22').flag, 'high');
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BLOOD_GROUPS, RH, EMPTY_SOS,
  normalizeSos, sosIsFilled, bloodLine, sosLines, sosText,
} from '../src/sos.js';

test('пустая карточка не считается заполненной', () => {
  assert.equal(sosIsFilled(EMPTY_SOS), false);
  assert.equal(sosIsFilled(null), false);
});

test('нормализация обрезает пробелы и длину', () => {
  const sos = normalizeSos({
    blood: 'II (A)',
    rh: '+',
    allergies: '  пенициллин, пыльца  ',
    conditions: 'подагра',
    medications: ' ' + 'аллопуринол '.repeat(30),
    contactName: ' Ольга ',
    contactPhone: ' +375 29 000-00-00 ',
  });
  assert.equal(sos.allergies, 'пенициллин, пыльца');
  assert.equal(sos.contactName, 'Ольга');
  assert.ok(sos.medications.length <= 300);
  assert.ok(sos.blood === 'II (A)');
});

test('неизвестная группа крови не сохраняется', () => {
  const sos = normalizeSos({ blood: 'V (Z)' });
  assert.equal(sos.blood, '');
  assert.ok(BLOOD_GROUPS.includes('I (0)'));
  assert.ok(RH.includes('−'));
});

test('строка крови: группа и резус, пустая — «не указана»', () => {
  assert.equal(bloodLine({ blood: 'II (A)', rh: '+' }), 'II (A) Rh+');
  assert.equal(bloodLine({ blood: 'I (0)', rh: 'не знаю' }), 'I (0)');
  assert.equal(bloodLine({}), 'не указана');
});

test('на карточке только заполненные поля, в порядке важности', () => {
  const lines = sosLines({
    blood: 'II (A)', rh: '+', allergies: 'пенициллин',
    contacts: '',
  });
  const labels = lines.map((l) => l.label);
  assert.deepEqual(labels, ['Группа крови', 'Аллергии']);
  assert.equal(lines[0].value, 'II (A) Rh+');
});

test('текст для копирования — по строке на поле', () => {
  const text = sosText({ blood: 'I (0)', allergies: 'нет' });
  assert.match(text, /Группа крови: I \(0\)/);
  assert.match(text, /Аллергии: нет/);
  assert.equal(sosText({}), 'SOS-карточка пустая.');
});

test('заполненная заметка попадает, пустая не попадает', () => {
  assert.equal(sosLines({ note: '  ' }).length, 0);
  assert.equal(sosLines({ note: 'Водительские права в сумке' }).length, 1);
});

test('пустая SOS-карточка (null) не роняет сводку врачу', () => {
  assert.deepEqual(normalizeSos(null), EMPTY_SOS);
  assert.deepEqual(sosLines(null), []);
  assert.equal(sosText(null), 'SOS-карточка пустая.');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { scope, predict } = require('../extension/editor.js');

function expand(text, phrase, kind) {
  const at = text.indexOf(phrase);
  assert.notEqual(at, -1);
  const { start, end } = scope(text, at, at + phrase.length, kind);
  return text.slice(start, end);
}

test('selection preserves exact UTF-16 offsets even for repeated text', () => {
  const source = 'a 🍊 a 🍊';
  assert.deepEqual(scope(source, 5, 9, 'selection'), { start: 5, end: 9 });
});

test('invalid ranges and unknown scopes cannot silently widen the edit', () => {
  for (const [start, end] of [[0, 0], [-1, 2], [3, 1], [0, 5], [0.5, 2], [1, 2], [2, 4], [3, 4]]) {
    assert.throws(() => scope('a🍊 ', start, end, 'selection'), /select|range|offset/i);
  }
  assert.throws(() => scope('abc', 0, 1, 'document'), /scope/i);
});

test('nearby preserves indentation, wrapped lines and CRLF but excludes blank separators and headings', () => {
  const text = '= Title\r\n  First line\r\nsecond 🍊 line  \r\n \t\r\nLast\r\n== Next\r\nBody';
  assert.equal(expand(text, '🍊', 'nearby'), '  First line\r\nsecond 🍊 line  ');
  assert.equal(expand(text, 'Last', 'nearby'), 'Last');
  assert.equal(expand(text, 'Next', 'nearby'), '== Next');
  assert.equal(expand(text, 'Body', 'nearby'), 'Body');
  assert.throws(() => expand(text, 'line  \r\n \t\r\nLast', 'nearby'), /paragraph/i);
});

test('section includes its heading and descendants, stopping at a peer or ancestor', () => {
  const child = '== One\nA\n=== Deep\nB';
  const parent = '= 🍊\nIntro\n' + child + '\n\n== Two\nC';
  const text = 'Preamble\n' + parent + '\n \n= Next\nD\n';
  assert.equal(expand(text, 'Intro', 'section'), parent);
  assert.equal(expand(text, 'One', 'section'), child);
  assert.equal(expand(text, 'Deep', 'section'), '=== Deep\nB');
  assert.equal(expand(text, 'Two', 'section'), '== Two\nC');
  assert.equal(expand(text, 'Next', 'section'), '= Next\nD');
  assert.throws(() => expand(text, 'Preamble', 'section'), /heading|section/i);
  assert.throws(() => expand(text, 'B\n\n== Two', 'section'), /section/i);
});

test('examples and comments do not act as section headings', () => {
  const body = '= Real\r\nText\r\n```typ\r\n= Raw\r\n```\r\n/* nested /* x */\r\n= Comment\r\n*/\r\n=not-a-heading\r\nEnd';
  assert.equal(expand(body + '\r\n= Stop', 'End', 'section'), body);
  assert.throws(() => expand('= Top\nText\n```\n= Mystery', 'Text', 'section'), /ambiguous|unclosed|raw/i);
});

test('line-leading equals in display math are not headings; computed headings require explicit selection', () => {
  const formula = '= Proof\n$ x\n= y $\nDone';
  assert.equal(expand(formula + '\n= Next', 'Done', 'section'), formula);
  assert.throws(() => expand('= First\nA\n#heading(level: n)[Next]\nB', 'A', 'section'), /heading|ambiguous/i);
});

test('prediction returns just the untyped suffix for Typst markup, code and math', () => {
  assert.equal(predict('#fig'), 'ure()');
  assert.equal(predict('#set te'), 'xt(size: 11pt)');
  assert.equal(predict('#let shade = rg'), 'b("")');
  assert.equal(predict('We have $ al'), 'pha');
  assert.equal(predict('ordinary fig'), '');
  assert.equal(predict('ordinary rg'), '');
});

test('reuse visible words and local identifiers, preferring the same preceding word', () => {
  assert.equal(predict('water transport. another transaction. water tra'), 'nsport');
  assert.equal(predict('Caféine\nCaf'), 'éine');
  assert.equal(predict('#let body-size = 11pt\n#bod'), 'y-size');
  assert.equal(predict('pre\nprediction', 3), 'diction');
  assert.equal(predict('pre'), ''); // No memory across calls/documents.
});

test('no suggestion for indent, short or completed words, or a caret over existing source', () => {
  for (const text of ['', '   ', '\t', '#', 'reuse r', 'complete complete', 'word ']) {
    assert.equal(predict(text), '');
  }
  assert.equal(predict('#figure()', 4), '');
  assert.equal(predict('transport tra more', 13), '');
  assert.equal(predict('#fig', 12), '');
});

/**
 * Tests des évolutions 1.1.0 : formatage d'une sélection, blocs non équilibrés,
 * règles d'indentation à la frappe, documentation GIS au survol.
 * Lancement : npm test
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { analyzeRte, formatRte, formatRteRange } from '../formatter';
import { findHoverDoc } from '../hover-docs';

const src = (lines: string[]) => lines.join('\n') + '\n';

// ── Formatage d'une sélection ────────────────────────────────────────────────

test('sélection : niveau calculé sur tout le document', () => {
    const doc = src([
        'begin',
        'if a then',
        'x := 1',
        'y := 2',
        'endif',
        'endbegin',
    ]);
    // lignes 2 et 3 (x := 1, y := 2) : à l'intérieur du if, lui-même dans begin
    assert.deepEqual(formatRteRange(doc, 2, 3), ['        x := 1', '        y := 2']);
});

test('sélection : lignes vides conservées, même nombre de lignes', () => {
    const doc = src(['begin', '', '', '', 'x := 1', 'endbegin']);
    const out = formatRteRange(doc, 0, 5);
    assert.equal(out.length, 6);
    assert.deepEqual(out, ['begin', '', '', '', '    x := 1', 'endbegin']);
});

test('document : lignes vides toujours limitées par maxEmptyLines', () => {
    const doc = src(['begin', '', '', '', 'x := 1', 'endbegin']);
    assert.equal(formatRte(doc, { maxEmptyLines: 1 }), src(['begin', '', '    x := 1', 'endbegin']));
});

// ── Blocs non équilibrés ─────────────────────────────────────────────────────

const issues = (lines: string[]) => analyzeRte(src(lines)).issues.map(i => [i.kind, i.line, i.keyword]);

test('structure correcte : aucune anomalie', () => {
    assert.deepEqual(issues([
        'begin',
        'if a then x := 1 endif',
        'while n < 3 do',
        'n++',
        'endwhile',
        'switch t',
        'case "a":',
        'x := 1',
        'endswitch',
        'endbegin',
        'function bfTest()',
        'if a',
        'and b then',
        'x := 1',
        'else',
        'x := 2',
        'endif',
        'endfunction',
    ]), []);
});

test('endif sans if', () => {
    assert.deepEqual(issues(['begin', 'x := 1', 'endif', 'endbegin']), [['unexpected-close', 2, 'endif']]);
});

test('bloc non refermé avant la fermeture du bloc parent', () => {
    assert.deepEqual(issues(['begin', 'if a then', 'x := 1', 'endbegin']), [['unclosed', 1, 'if']]);
});

test('bloc jamais refermé en fin de fichier', () => {
    assert.deepEqual(issues(['function bfTest()', 'x := 1']), [['unclosed', 0, 'function']]);
});

test('else sans if', () => {
    assert.deepEqual(issues(['begin', 'else', 'endbegin']), [['else-without-if', 1, 'else']]);
});

test('while ... then signalé sur la ligne du while, endwhile accepté', () => {
    assert.deepEqual(issues(['begin', 'while TRUE then', 'x := 1', 'endwhile', 'endbegin']), [['while-then', 1, 'while']]);
});

test('commentaires et chaînes ignorés pour la structure', () => {
    assert.deepEqual(issues(['begin', '! endif', 'log("endwhile")', '/* if a then */', 'endbegin']), []);
});

// ── Règles d'indentation à la frappe (language-configuration.json) ──────────

const langConf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'language-configuration.json'), 'utf8'));
const increase = new RegExp(langConf.indentationRules.increaseIndentPattern, 'i');
const decrease = new RegExp(langConf.indentationRules.decreaseIndentPattern, 'i');

test('frappe : lignes qui augmentent l\'indentation', () => {
    for (const l of ['if a then', '    if(a) then', 'if a then ! commentaire', 'while(n in t) do', 'else',
        'function bfPrintMessage()', 'function main()', 'nodeout Score:X gGA', 'switch t', 'case "a":',
        'default:', 'begin', 'end']) {
        assert.ok(increase.test(l), `devrait augmenter : ${l}`);
    }
});

test('frappe : lignes qui n\'augmentent pas l\'indentation', () => {
    for (const l of ['if a then x := 1 endif', 'x := 1', 'endif', 'endbegin', 'nodeout X gGA endnodeout', 'tEnd := 1']) {
        assert.ok(!increase.test(l), `ne devrait pas augmenter : ${l}`);
    }
});

test('frappe : lignes qui diminuent l\'indentation', () => {
    for (const l of ['endif', '    endwhile', 'else', 'endnodeout', 'endfunction', 'endswitch']) {
        assert.ok(decrease.test(l), `devrait diminuer : ${l}`);
    }
    for (const l of ['x := 1', 'case "a":', 'tEndif := 1']) {
        assert.ok(!decrease.test(l), `ne devrait pas diminuer : ${l}`);
    }
});

// ── Documentation GIS au survol ──────────────────────────────────────────────

test('survol : fonctions GIS documentées', () => {
    for (const w of ['addDocumentError', 'addTimeLine', 'searchPartnerAIO', 'getBillingPreference',
        'checkUpdateCDV', 'loadjson', 'sqlFetch', 'next']) {
        const d = findHoverDoc(w);
        assert.ok(d, `doc absente : ${w}`);
        assert.match(d!.description, /GIS uniquement/);
    }
});

test('survol : variante GIS de http (8 arguments, code HTTP renvoyé)', () => {
    const d = findHoverDoc('http');
    assert.ok(d?.gis);
    assert.match(d!.gis!.signature, /tResult\)/);
});

/**
 * Tests du formatter RTE (node:test, sans dépendance VS Code)
 * Lancement : npm test
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { formatRte } from '../formatter';

/** Formate un tableau de lignes (LF, 4 espaces) et renvoie le tableau de lignes obtenu. */
function fmt(lines: string[]): string[] {
    return formatRte(lines.join('\n') + '\n').replace(/\n$/, '').split('\n');
}

/** Supprime l'indentation, pour vérifier que le formatter la reconstruit. */
function flat(lines: string[]): string[] {
    return lines.map(l => l.trim());
}

/** Vérifie que le code, désindenté puis formaté, redonne exactement l'attendu. */
function assertFormat(expected: string[]): void {
    assert.deepEqual(fmt(flat(expected)), expected);
}

test('blocs begin / if / else / while', () => {
    assertFormat([
        'begin',
        '    if a = 1 then',
        '        x := 1',
        '    else',
        '        x := 2',
        '    endif',
        '    while nI < 10 do',
        '        nI++',
        '    endwhile',
        'endbegin',
    ]);
});

test('if ... then ... endif sur une seule ligne : pas de décalage', () => {
    assertFormat([
        'function bfTest()',
        '    if (t = EMPTY or t = "null") then t := "0" endif',
        '    if n < 0 then n := 0 - n endif',
        '    x := 1',
        'endfunction',
        'function bfSuite()',
        '    y := 2',
        'endfunction',
    ]);
});

test('nodeout imbriqués', () => {
    assertFormat([
        'nodeout Score:MonetaryAmount gGInvoice,gGInvoiceTotal',
        '    if tTotal <> EMPTY then',
        '        eEcore:MonetaryAmount := tTotal',
        '    endif',
        'endnodeout',
    ]);
});

test('switch / case / default', () => {
    assertFormat([
        'switch tId',
        '    case "a":',
        '        x := 1',
        '    case "b":',
        '        x := 2',
        '    default:',
        '        x := 0',
        'endswitch',
    ]);
});

test('mots-clés dans une chaîne ou un commentaire de fin de ligne ignorés', () => {
    assertFormat([
        'begin',
        '    log("if x then", "while")',
        '    x := 1 ! if y then',
        '    y := 2',
        'endbegin',
    ]);
});

test('else ! commentaire', () => {
    assertFormat([
        'if a then',
        '    x := 1',
        'else ! cas SENDING',
        '    x := 2',
        'endif',
    ]);
});

test('then reporté sur la ligne suivante', () => {
    assertFormat([
        'if a = 1',
        '    and b = 2 then',
        '    x := 1',
        'endif',
        'y := 2',
    ]);
});

test('commentaire de bloc : contenu conservé, aucun effet sur l\'indentation', () => {
    const input = [
        'begin',
        '/*',
        '  if a then',
        '      ancien code',
        '*/',
        'x := 1',
        'endbegin',
    ];
    assert.deepEqual(fmt(input), [
        'begin',
        '    /*',
        '  if a then',
        '      ancien code',
        '*/',
        '    x := 1',
        'endbegin',
    ]);
});

test('commentaire de bloc sur une ligne et après du code', () => {
    assertFormat([
        'begin',
        '    /* if a then */ x := 1',
        '    y := 2 /* while b do */',
        '    z := 3',
        'endbegin',
    ]);
});

test('commentaire de bloc ouvert en fin de ligne de code', () => {
    const input = [
        'begin',
        'x := 1 /* debut',
        'if a then',
        'fin */',
        'y := 2',
        'endbegin',
    ];
    assert.deepEqual(fmt(input), [
        'begin',
        '    x := 1 /* debut',
        'if a then',
        'fin */',
        '    y := 2',
        'endbegin',
    ]);
});

test('fins de ligne CRLF conservées', () => {
    const out = formatRte('begin\r\nx := 1\r\nendbegin\r\n');
    assert.equal(out, 'begin\r\n    x := 1\r\nendbegin\r\n');
});

test('fins de ligne LF conservées', () => {
    const out = formatRte('begin\nx := 1\nendbegin\n');
    assert.equal(out, 'begin\n    x := 1\nendbegin\n');
});

test('formatage idempotent', () => {
    const src = [
        'begin',
        'if a then x := 1 endif',
        'nodeout X gGA',
        'if b then',
        'y := 2',
        'endif',
        'endnodeout',
        'endbegin',
    ].join('\r\n') + '\r\n';
    const once = formatRte(src);
    assert.equal(formatRte(once), once);
});

test('directives préprocesseur en colonne 0', () => {
    assertFormat([
        'begin',
        '#include "generix_fct_V1_3.inc"',
        '    x := 1',
        'endbegin',
    ]);
});

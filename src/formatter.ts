/**
 * Formatter RTE pour TradeXpress Infinity et GIS
 * Basé sur la documentation officielle (User Guide v1.16)
 *
 * Règles appliquées :
 * - Indentation à 1 tab (configurable)
 * - Blocs ouvrants/fermants reconnus selon la syntaxe RTE officielle
 * - Les commentaires (! et %) sont préservés sans modification
 * - Les directives préprocesseur (#include, #define…) restent en colonne 0
 * - Les lignes vides sont conservées (max 2 consécutives, configurable)
 *
 * analyzeRte fait une seule passe sur le source et fournit :
 * - la ligne formatée correspondant à chaque ligne du source (même nombre de lignes),
 *   utilisée par le formatage du document et par le formatage d'une sélection ;
 * - les blocs non équilibrés (fermeture sans ouverture, bloc non refermé…).
 */

export interface FormatterOptions {
    tabSize: number;       // taille de l'indentation (espaces)
    useTabs: boolean;      // utiliser des tabs ou des espaces
    maxEmptyLines: number; // nombre max de lignes vides consécutives
}

const DEFAULT_OPTIONS: FormatterOptions = {
    tabSize: 4,
    useTabs: false,
    maxEmptyLines: 2
};

// Mots-clés qui ouvrent un bloc (indentation augmente APRÈS)
const BLOCK_OPEN = /^(begin|line\b|line\s*\(|line\s+'|segment\b|default\b|function\b|end\b|if\b.*\bthen\b|while\b.*\bdo\b|switch\b|try\b|catch\b|finally\b|inline\b|nodein\b|nodeout\b)\s*(\(.*\)|'.*'|.*)?$/i;

// Mots-clés qui ferment un bloc (indentation diminue AVANT)
const BLOCK_CLOSE = /^(endbegin|endline|endsegment|enddefault|endfunction|endend|endif|endwhile|endtry|endinline|catch\b|finally\b|endnodein\b|endnodeout\b)\b/i;

// Mots-clés qui ferment ET ouvrent (else : referme le if, ouvre un nouveau bloc)
const BLOCK_ELSE = /^(else)\b/i;

// case : ferme le case précédent et en ouvre un nouveau
const BLOCK_CASE = /^(case\b|default\s*:)/i;

// Directives préprocesseur : toujours en colonne 0
const PREPROCESSOR = /^#/;

// Fermeture présente sur la même ligne que l'ouverture (ex. if x then y endif) :
// le bloc est complet, l'indentation ne doit pas augmenter
const SAME_LINE_CLOSE = /\bend(if|while|nodein|nodeout|switch|try|inline|function|line|segment|default)\b/i;

// if / while dont le then / do est reporté sur une ligne suivante
const OPEN_WITHOUT_KEYWORD = /^(if|while)\b/i;
const TRAILING_THEN_DO = /\b(then|do)\s*$/i;

// Mot-clé de fermeture -> type du bloc qu'il referme
const CLOSE_KIND: Record<string, string> = {
    endbegin: 'begin', endend: 'end', endline: 'line', endsegment: 'segment',
    enddefault: 'default', endfunction: 'function', endif: 'if', endwhile: 'while',
    endswitch: 'switch', endtry: 'try', endinline: 'inline',
    endnodein: 'nodein', endnodeout: 'nodeout'
};

/** Type d'anomalie de structure détectée. */
export type BlockIssueKind = 'unexpected-close' | 'unclosed' | 'else-without-if' | 'while-then';

export interface BlockIssue {
    kind: BlockIssueKind;
    line: number;      // ligne concernée (0-based)
    keyword: string;   // mot-clé concerné (ex. endif, if)
    message: string;   // message lisible
}

export interface RteAnalysis {
    /** Ligne formatée pour chaque ligne du source (vide = ''), même nombre de lignes */
    lines: string[];
    /** Lignes vides hors commentaire de bloc, que le formatage du document peut regrouper */
    collapsible: boolean[];
    /** Anomalies de structure */
    issues: BlockIssue[];
    /** Fin de ligne du source */
    eol: string;
}

interface ScannedLine {
    code: string;          // partie "code" de la ligne
    inBlockComment: boolean; // état à la fin de la ligne : dans un commentaire /* ... */
}

interface OpenBlock {
    kind: string;
    line: number;
}

/**
 * Partie "code" d'une ligne : contenu des chaînes vidé, commentaires de bloc (/* ... *\/)
 * et commentaire de fin (!) retirés, pour que les mots-clés présents dans une chaîne
 * ou un commentaire soient ignorés.
 * inBlockComment indique si la ligne commence à l'intérieur d'un commentaire de bloc.
 */
function scanLine(line: string, inBlockComment: boolean): ScannedLine {
    let out = '';
    let inString = false;
    let inBlock = inBlockComment;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inBlock) {
            if (ch === '*' && line[i + 1] === '/') {
                inBlock = false;
                i++;
            }
        } else if (ch === '"') {
            inString = !inString;
            out += ch;
        } else if (inString) {
            continue;
        } else if (ch === '/' && line[i + 1] === '*') {
            inBlock = true;
            i++;
        } else if (ch === '!') {
            break;
        } else {
            out += ch;
        }
    }
    return { code: out.trim(), inBlockComment: inBlock };
}

/** Ligne qui ouvre un bloc resté ouvert à la fin de la ligne. */
function opensBlock(code: string): boolean {
    return BLOCK_OPEN.test(code) && !SAME_LINE_CLOSE.test(code);
}

/** Type du bloc ouvert par une ligne (begin, if, nodeout…). */
function openKind(code: string): string {
    const word = (code.match(/^[a-z]+/i) || [''])[0].toLowerCase();
    return word;
}

/**
 * Analyse le source RTE : indentation de chaque ligne et anomalies de structure.
 */
export function analyzeRte(source: string, options: Partial<FormatterOptions> = {}): RteAnalysis {
    const opts: FormatterOptions = { ...DEFAULT_OPTIONS, ...options };
    const indent = opts.useTabs ? '\t' : ' '.repeat(opts.tabSize);

    // Fin de ligne conservée : CRLF si le fichier en contient, LF sinon
    const eol = source.includes('\r\n') ? '\r\n' : '\n';

    const lines = source.split(/\r?\n/);
    const result: string[] = [];
    const collapsible: boolean[] = [];
    const issues: BlockIssue[] = [];
    let level = 0;

    const switchLevels: number[] = [];
    // if / while ouvert sur une ligne précédente, en attente de son then / do
    let pendingOpen: OpenBlock | null = null;
    // ligne courante à l'intérieur d'un commentaire de bloc /* ... */
    let inBlockComment = false;
    // pile des blocs ouverts, pour la détection des anomalies (sans effet sur l'indentation)
    const stack: OpenBlock[] = [];

    const push = (text: string, canCollapse = false) => {
        result.push(text);
        collapsible.push(canCollapse);
    };

    /** Referme le bloc de type kind ; signale les anomalies. */
    const closeBlock = (kind: string, keyword: string, lineNo: number) => {
        let pos = -1;
        for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i].kind === kind) { pos = i; break; }
        }
        if (pos === -1) {
            issues.push({
                kind: 'unexpected-close', line: lineNo, keyword,
                message: `${keyword} sans ${kind} correspondant`
            });
            return;
        }
        // Blocs ouverts après celui que l'on referme : jamais refermés
        for (let i = stack.length - 1; i > pos; i--) {
            const b = stack[i];
            issues.push({
                kind: 'unclosed', line: b.line, keyword: b.kind,
                message: `${b.kind} ouvert ligne ${b.line + 1} non refermé avant le ${keyword} de la ligne ${lineNo + 1}`
            });
        }
        stack.length = pos;
    };

    lines.forEach((rawLine, lineNo) => {
        const line = rawLine.trim();

        // --- Intérieur d'un commentaire de bloc : ligne conservée telle quelle ---
        if (inBlockComment) {
            inBlockComment = scanLine(line, true).inBlockComment;
            push(rawLine.replace(/\s+$/, ''));
            return;
        }

        // --- Lignes vides ---
        if (line === '') {
            push('', true);
            return;
        }

        // --- Préprocesseur (#include, #define…) : toujours colonne 0 ---
        if (PREPROCESSOR.test(line)) {
            push(line);
            return;
        }

        // --- Commentaires (! et %) : indenter normalement ---
        if (line.startsWith('!') || line.startsWith('%')) {
            push(indent.repeat(level) + line);
            return;
        }

        const scanned = scanLine(line, false);
        const code = scanned.code;
        inBlockComment = scanned.inBlockComment;

        // --- Condition sur plusieurs lignes : le then / do ouvre le bloc ---
        if (pendingOpen) {
            push(indent.repeat(level + 1) + line);
            if (TRAILING_THEN_DO.test(code)) {
                stack.push(pendingOpen);
                pendingOpen = null;
                level++;
            }
            return;
        }

        // --- else : ferme et ouvre ---
        if (BLOCK_ELSE.test(code)) {
            level = Math.max(0, level - 1);
            push(indent.repeat(level) + line);
            level++;
            if (stack.length === 0 || stack[stack.length - 1].kind !== 'if') {
                issues.push({
                    kind: 'else-without-if', line: lineNo, keyword: 'else',
                    message: 'else sans if ouvert'
                });
            }
            // "else if ... then" : le if ouvre son propre bloc
            const rest = code.replace(BLOCK_ELSE, '').trim();
            if (rest !== '' && opensBlock(rest)) {
                level++;
                stack.push({ kind: 'if', line: lineNo });
            }
            return;
        }

        // --- Fermeture de bloc : dé-indenter AVANT ---
        if (BLOCK_CLOSE.test(code)) {
            level = Math.max(0, level - 1);
            push(indent.repeat(level) + line);
            const keyword = (code.match(/^[a-z]+/i) || [''])[0].toLowerCase();
            if (keyword === 'catch' || keyword === 'finally') {
                // catch et finally referment le bloc try et en ouvrent un nouveau
                closeBlock('try', keyword, lineNo);
                stack.push({ kind: 'try', line: lineNo });
                level++;
            } else {
                closeBlock(CLOSE_KIND[keyword], keyword, lineNo);
            }
            return;
        }

        // --- Ouverture switch : mémoriser le niveau ---
        if (/^switch\b/i.test(code)) {
            push(indent.repeat(level) + line);
            switchLevels.push(level);
            stack.push({ kind: 'switch', line: lineNo });
            level++;
            return;
        }

        // --- case/default : revenir au niveau switch+1 ---
        if (BLOCK_CASE.test(code)) {
            const switchLevel = switchLevels.length > 0
                ? switchLevels[switchLevels.length - 1]
                : Math.max(0, level - 1);
            push(indent.repeat(switchLevel + 1) + line);
            level = switchLevel + 2;
            return;
        }

        // --- endswitch : dépiler ---
        if (/^endswitch\b/i.test(code)) {
            if (switchLevels.length > 0) {
                level = switchLevels.pop()!;
            }
            push(indent.repeat(level) + line);
            closeBlock('switch', 'endswitch', lineNo);
            return;
        }

        // --- Ligne normale ---
        push(indent.repeat(level) + line);

        // --- Ouverture de bloc : indenter APRÈS ---
        // (sauf bloc ouvert et refermé sur la même ligne : if x then y endif)
        if (opensBlock(code)) {
            level++;
            stack.push({ kind: openKind(code), line: lineNo });
        } else if (/^while\b.*\bthen\s*$/i.test(code)) {
            // while ... then : do attendu. Indentation inchangée, bloc suivi pour le endwhile
            issues.push({
                kind: 'while-then', line: lineNo, keyword: 'while',
                message: 'while terminé par then : do attendu (while condition do)'
            });
            stack.push({ kind: 'while', line: lineNo });
        } else if (OPEN_WITHOUT_KEYWORD.test(code) && !TRAILING_THEN_DO.test(code) && !SAME_LINE_CLOSE.test(code)) {
            // if / while dont le then / do est sur une ligne suivante
            pendingOpen = { kind: openKind(code), line: lineNo };
        }
    });

    if (pendingOpen) {
        const p: OpenBlock = pendingOpen;
        issues.push({
            kind: 'unclosed', line: p.line, keyword: p.kind,
            message: `${p.kind} ligne ${p.line + 1} sans ${p.kind === 'if' ? 'then' : 'do'}`
        });
    }
    for (const b of stack) {
        issues.push({
            kind: 'unclosed', line: b.line, keyword: b.kind,
            message: `${b.kind} ouvert ligne ${b.line + 1} jamais refermé`
        });
    }
    issues.sort((a, b) => a.line - b.line);

    return { lines: result, collapsible, issues, eol };
}

/**
 * Formate le document complet.
 */
export function formatRte(source: string, options: Partial<FormatterOptions> = {}): string {
    const opts: FormatterOptions = { ...DEFAULT_OPTIONS, ...options };
    const analysis = analyzeRte(source, opts);

    // Lignes vides : limiter les répétitions (hors commentaires de bloc)
    const result: string[] = [];
    let consecutiveEmpty = 0;
    analysis.lines.forEach((text, i) => {
        if (analysis.collapsible[i]) {
            consecutiveEmpty++;
            if (consecutiveEmpty <= opts.maxEmptyLines) {
                result.push('');
            }
            return;
        }
        consecutiveEmpty = 0;
        result.push(text);
    });

    // Supprimer les lignes vides en fin de fichier
    while (result.length > 0 && result[result.length - 1] === '') {
        result.pop();
    }

    return result.join(analysis.eol) + analysis.eol;
}

/**
 * Formate les lignes startLine à endLine (0-based, incluses) en tenant compte
 * de tout le document pour le niveau d'indentation.
 * Renvoie les lignes formatées de la plage (même nombre de lignes, lignes vides conservées).
 */
export function formatRteRange(source: string, startLine: number, endLine: number,
    options: Partial<FormatterOptions> = {}): string[] {
    const analysis = analyzeRte(source, options);
    return analysis.lines.slice(startLine, endLine + 1);
}

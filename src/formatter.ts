/**
 * Formatter RTE pour TradeXpress Infinity
 * Basé sur la documentation officielle (User Guide v1.16)
 *
 * Règles appliquées :
 * - Indentation à 1 tab (configurable)
 * - Blocs ouvrants/fermants reconnus selon la syntaxe RTE officielle
 * - Les commentaires (! et %) sont préservés sans modification
 * - Les directives préprocesseur (#include, #define…) restent en colonne 0
 * - Les lignes vides sont conservées (max 2 consécutives)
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

interface ScannedLine {
    code: string;          // partie "code" de la ligne
    inBlockComment: boolean; // état à la fin de la ligne : dans un commentaire /* ... */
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

export function formatRte(source: string, options: Partial<FormatterOptions> = {}): string {
    const opts: FormatterOptions = { ...DEFAULT_OPTIONS, ...options };
    const indent = opts.useTabs ? '\t' : ' '.repeat(opts.tabSize);

    // Fin de ligne conservée : CRLF si le fichier en contient, LF sinon
    const eol = source.includes('\r\n') ? '\r\n' : '\n';

    const lines = source.split(/\r?\n/);
    const result: string[] = [];
    let level = 0;
    let consecutiveEmpty = 0;

    const switchLevels: number[] = [];
    // if / while ouvert sur une ligne précédente, en attente de son then / do
    let pendingOpen = false;
    // ligne courante à l'intérieur d'un commentaire de bloc /* ... */
    let inBlockComment = false;

    for (const rawLine of lines) {
        const line = rawLine.trim();

        // --- Intérieur d'un commentaire de bloc : ligne conservée telle quelle ---
        if (inBlockComment) {
            inBlockComment = scanLine(line, true).inBlockComment;
            result.push(rawLine.replace(/\s+$/, ''));
            consecutiveEmpty = 0;
            continue;
        }

        // --- Lignes vides : limiter les répétitions ---
        if (line === '') {
            consecutiveEmpty++;
            if (consecutiveEmpty <= opts.maxEmptyLines) {
                result.push('');
            }
            continue;
        }
        consecutiveEmpty = 0;

        // --- Préprocesseur (#include, #define…) : toujours colonne 0 ---
        if (PREPROCESSOR.test(line)) {
            result.push(line);
            continue;
        }

        // --- Commentaires (! et %) : indenter normalement ---
        if (line.startsWith('!') || line.startsWith('%')) {
            result.push(indent.repeat(level) + line);
            continue;
        }

        const scanned = scanLine(line, false);
        const code = scanned.code;
        inBlockComment = scanned.inBlockComment;

        // --- Condition sur plusieurs lignes : le then / do ouvre le bloc ---
        if (pendingOpen) {
            result.push(indent.repeat(level + 1) + line);
            if (TRAILING_THEN_DO.test(code)) {
                pendingOpen = false;
                level++;
            }
            continue;
        }

        // --- else : ferme et ouvre ---
        if (BLOCK_ELSE.test(code)) {
            level = Math.max(0, level - 1);
            result.push(indent.repeat(level) + line);
            level++;
            // "else if ... then" : le if ouvre son propre bloc
            const rest = code.replace(BLOCK_ELSE, '').trim();
            if (rest !== '' && opensBlock(rest)) {
                level++;
            }
            continue;
        }

        // --- Fermeture de bloc : dé-indenter AVANT ---
        if (BLOCK_CLOSE.test(code)) {
            level = Math.max(0, level - 1);
            result.push(indent.repeat(level) + line);
            // catch et finally ouvrent aussi un bloc après eux
            if (/^(catch|finally)\b/i.test(line)) {
                level++;
            }
            continue;
        }

        // --- Ouverture switch : mémoriser le niveau ---
        if (/^switch\b/i.test(line)) {
            result.push(indent.repeat(level) + line);
            switchLevels.push(level);
            level++;
            continue;
        }

        // --- case/default : revenir au niveau switch+1 ---
        if (BLOCK_CASE.test(line)) {
            const switchLevel = switchLevels.length > 0 
                ? switchLevels[switchLevels.length - 1] 
                : Math.max(0, level - 1);
            level = switchLevel + 1;
            result.push(indent.repeat(switchLevel + 1) + line);
            level = switchLevel + 2;
            continue;
        }

         // --- endswitch : dépiler ---
        if (/^endswitch\b/i.test(line)) {
            if (switchLevels.length > 0) {
                level = switchLevels.pop()!;
            }
            result.push(indent.repeat(level) + line);
            continue;
        }

        // --- Ligne normale ---
        result.push(indent.repeat(level) + line);

        // --- Ouverture de bloc : indenter APRÈS ---
        // (sauf bloc ouvert et refermé sur la même ligne : if x then y endif)
        if (opensBlock(code)) {
            level++;
        } else if (OPEN_WITHOUT_KEYWORD.test(code) && !TRAILING_THEN_DO.test(code) && !SAME_LINE_CLOSE.test(code)) {
            // if / while dont le then / do est sur une ligne suivante
            pendingOpen = true;
        }
    }

    // Supprimer les lignes vides en fin de fichier
    while (result.length > 0 && result[result.length - 1] === '') {
        result.pop();
    }

    return result.join(eol) + eol;
}

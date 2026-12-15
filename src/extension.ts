import * as vscode from 'vscode';
import * as path from 'path';
import { formatRte, formatRteRange, analyzeRte } from './formatter';
import { findHoverDoc } from './hover-docs';

/** Paramètres de l'extension (section tradexpressRte des paramètres VS Code). */
function config(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration('tradexpressRte');
}

export function activate(context: vscode.ExtensionContext): void {

    const formatOptions = (options: vscode.FormattingOptions) => ({
        tabSize: options.tabSize,
        useTabs: !options.insertSpaces,
        maxEmptyLines: Math.max(0, config().get<number>('format.maxEmptyLines', 2))
    });

    // ── 1. FORMATTER ──────────────────────────────────────────────────────────
    const formatter = vscode.languages.registerDocumentFormattingEditProvider('rte', {
        provideDocumentFormattingEdits(
            document: vscode.TextDocument,
            options: vscode.FormattingOptions
        ): vscode.TextEdit[] {
            const source = document.getText();
            const formatted = formatRte(source, formatOptions(options));

            // Ne retourner un edit que si le contenu a changé
            if (formatted === source) { return []; }

            const fullRange = new vscode.Range(
                document.positionAt(0),
                document.positionAt(source.length)
            );
            return [vscode.TextEdit.replace(fullRange, formatted)];
        }
    });

    // ── 1 bis. FORMATAGE D'UNE SÉLECTION ──────────────────────────────────────
    // L'indentation est calculée sur tout le document ; seules les lignes de la
    // sélection sont modifiées (les lignes vides ne sont pas regroupées).
    const rangeFormatter = vscode.languages.registerDocumentRangeFormattingEditProvider('rte', {
        provideDocumentRangeFormattingEdits(
            document: vscode.TextDocument,
            range: vscode.Range,
            options: vscode.FormattingOptions
        ): vscode.TextEdit[] {
            const start = range.start.line;
            // Sélection terminée en début de ligne : cette ligne n'est pas sélectionnée
            const end = (range.end.character === 0 && range.end.line > start) ? range.end.line - 1 : range.end.line;
            const formatted = formatRteRange(document.getText(), start, end, formatOptions(options));
            const edits: vscode.TextEdit[] = [];
            formatted.forEach((text, i) => {
                const line = document.lineAt(start + i);
                if (line.text !== text) {
                    edits.push(vscode.TextEdit.replace(line.range, text));
                }
            });
            return edits;
        }
    });

    // ── 1 ter. BLOCS NON ÉQUILIBRÉS (onglet Problèmes) ────────────────────────
    const diagnostics = vscode.languages.createDiagnosticCollection('rte');
    const pending = new Map<string, NodeJS.Timeout>();

    function refreshDiagnostics(document: vscode.TextDocument): void {
        if (document.languageId !== 'rte') { return; }
        if (!config().get<boolean>('diagnostics.enabled', true)) {
            diagnostics.delete(document.uri);
            return;
        }
        const { issues } = analyzeRte(document.getText());
        diagnostics.set(document.uri, issues.map(issue => {
            const line = document.lineAt(issue.line);
            const d = new vscode.Diagnostic(
                new vscode.Range(issue.line, line.firstNonWhitespaceCharacterIndex, issue.line, line.text.length),
                issue.message,
                vscode.DiagnosticSeverity.Warning
            );
            d.source = 'RTE';
            d.code = issue.kind;
            return d;
        }));
    }

    function scheduleDiagnostics(document: vscode.TextDocument): void {
        const key = document.uri.toString();
        const timer = pending.get(key);
        if (timer) { clearTimeout(timer); }
        pending.set(key, setTimeout(() => {
            pending.delete(key);
            refreshDiagnostics(document);
        }, 500));
    }

    vscode.workspace.textDocuments.forEach(refreshDiagnostics);
    const diagOnOpen = vscode.workspace.onDidOpenTextDocument(refreshDiagnostics);
    const diagOnChange = vscode.workspace.onDidChangeTextDocument(e => scheduleDiagnostics(e.document));
    const diagOnClose = vscode.workspace.onDidCloseTextDocument(d => diagnostics.delete(d.uri));
    const diagOnConfig = vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('tradexpressRte.diagnostics')) {
            vscode.workspace.textDocuments.forEach(refreshDiagnostics);
        }
    });

    // ── 2. HOVER DOCUMENTATION ────────────────────────────────────────────────
    const hover = vscode.languages.registerHoverProvider('rte', {
        provideHover(
            document: vscode.TextDocument,
            position: vscode.Position
        ): vscode.Hover | undefined {
            // Extraire le mot sous le curseur
            const wordRange = document.getWordRangeAtPosition(position, /[a-zA-Z_][a-zA-Z0-9_]*/);
            if (!wordRange) { return undefined; }
            const word = document.getText(wordRange);

            const doc = findHoverDoc(word);
            if (!doc) { return undefined; }

            const md = new vscode.MarkdownString();
            md.isTrusted = true;

            // Signature
            md.appendCodeblock(doc.signature, 'rte');

            // Description
            md.appendMarkdown('\n\n' + doc.description);

            // Exemple
            if (doc.example) {
                md.appendMarkdown('\n\n**Exemple :**');
                md.appendCodeblock(doc.example, 'rte');
            }

            // Comportement différent dans GIS
            if (doc.gis) {
                md.appendMarkdown('\n\n---\n\n**Dans GIS :**');
                md.appendCodeblock(doc.gis.signature, 'rte');
                md.appendMarkdown('\n\n' + doc.gis.description);
                if (doc.gis.example) {
                    md.appendCodeblock(doc.gis.example, 'rte');
                }
            }

            return new vscode.Hover(md, wordRange);
        }
    });

    // ── 3. Fonction commune pour appliquer le template
    // Fichiers en cours de traitement : la création d'un fichier déclenche à la fois
    // onDidCreateFiles et onDidOpenTextDocument, le template ne doit être inséré qu'une fois
    const templatesInProgress = new Set<string>();

    async function applyTemplate(uri: vscode.Uri): Promise<void> {
        // Uniquement les fichiers sur disque (pas les vues git, diff, etc.)
        if (uri.scheme !== 'file') { return; }
        const key = uri.toString();
        if (templatesInProgress.has(key)) { return; }
        templatesInProgress.add(key);
        try {
            const document = await vscode.workspace.openTextDocument(uri);
            if (document.languageId !== 'rte') { return; }
            if (document.getText().length > 0) { return; }

            const fileName = path.basename(uri.fsPath, path.extname(uri.fsPath));
            await insertTemplate(uri, fileName);
        } finally {
            templatesInProgress.delete(key);
        }
    }

    async function insertTemplate(uri: vscode.Uri, fileName: string): Promise<void> {
        // Date locale (toISOString donne la date UTC, décalée la nuit)
        const now = new Date();
        const date = [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0'),
        ].join('/');

        const content = [
            `% Programme : ${fileName}`,
            `% Date      : ${date}`,
            `% Auteur    : `,
            `% Description : `,
            `%`,
            ``,
            `#define PROG_NAME "${fileName}"`,
            `#define PROG_DATE "${date}"`,
            `#define PROG_VER  "1.0"`,
            ``,
            `!==================================================================`,
            `! BEGIN - Initialisation`,
            `!==================================================================`,
            `begin`,
            ``,
            `endbegin`,
            ``,
            `!==================================================================`,
            `! END - Finalisation`,
            `!==================================================================`,
            `end`,
            ``,
            `endend`,
        ].join('\n');

        const edit = new vscode.WorkspaceEdit();
        edit.insert(uri, new vscode.Position(0, 0), content);
        await vscode.workspace.applyEdit(edit);
    }

    // Création depuis VS Code
    const templateOnCreate = vscode.workspace.onDidCreateFiles(async (event) => {
        for (const file of event.files) {
            if (!file.fsPath.match(/\.(rte|inc)$/i)) { continue; }
            await applyTemplate(file);
        }
    });

    // Ouverture d'un fichier vide existant
    const templateOnOpen = vscode.workspace.onDidOpenTextDocument(async (document) => {
        if (document.uri.scheme !== 'file') { return; }
        if (document.languageId !== 'rte') { return; }
        if (document.getText().length > 0) { return; }
        // Attendre que VS Code assigne correctement le languageId
        await new Promise(resolve => setTimeout(resolve, 200));
        await applyTemplate(document.uri);
    });

    context.subscriptions.push(
        formatter, rangeFormatter, hover, templateOnCreate, templateOnOpen,
        diagnostics, diagOnOpen, diagOnChange, diagOnClose, diagOnConfig,
        { dispose: () => { pending.forEach(t => clearTimeout(t)); pending.clear(); } }
    );
}


export function deactivate(): void { }

import * as vscode from 'vscode';
import * as path from 'path';
import { formatRte } from './formatter';
import { findHoverDoc } from './hover-docs';

export function activate(context: vscode.ExtensionContext): void {

    // ── 1. FORMATTER ──────────────────────────────────────────────────────────
    const formatter = vscode.languages.registerDocumentFormattingEditProvider('rte', {
        provideDocumentFormattingEdits(
            document: vscode.TextDocument,
            options: vscode.FormattingOptions
        ): vscode.TextEdit[] {
            const source = document.getText();
            const formatted = formatRte(source, {
                tabSize: options.tabSize,
                useTabs: !options.insertSpaces,
                maxEmptyLines: 2
            });

            // Ne retourner un edit que si le contenu a changé
            if (formatted === source) { return []; }

            const fullRange = new vscode.Range(
                document.positionAt(0),
                document.positionAt(source.length)
            );
            return [vscode.TextEdit.replace(fullRange, formatted)];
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

    context.subscriptions.push(formatter, hover, templateOnCreate, templateOnOpen);
}


export function deactivate(): void { }

# Changelog

## 1.0.0

- Version initiale
- Ëcriture complète à partir de la documentation officielle v1.16
- Ajout : formatter (Shift+Alt+F) avec indentation automatique
- Ajout : documentation hover pour fonctions et mots-clés
- Amélioration : coloration syntaxique enrichie (SQL, HTTP, JSON, XML, exceptions, locales)
- Ajout : snippets étendus (SQL, HTTP, exceptions, commentaires)
- Ajout : `language-configuration.json` avec règles d'indentation et folding

## 1.0.1

- Coloration syntaxique : ajout des commentaire de block /* et */
- Indentation : Correction de l'indentation des switch / case

## 1.0.2
- Indentation : Correction des nodein / nodeout

## 1.0.3
- Indentation : un bloc ouvert et refermé sur la même ligne (`if x then y endif`) n'augmente plus l'indentation (décalage cumulé jusqu'aux `endfunction`)
- Indentation : mots-clés ignorés dans les chaînes et les commentaires de fin de ligne
- Indentation : prise en charge du `then` / `do` reporté sur une ligne suivante et du `else if`
- Repliage : un `if ... endif` sur une ligne n'ouvre plus de zone repliable
- Indentation : les commentaires de bloc `/* ... */` sont ignorés (contenu conservé tel quel)
- Formatter : fins de ligne conservées (CRLF ou LF) au lieu d'une conversion systématique en LF
- Ajout de tests unitaires du formatter (`npm test`)
- Ajout : modèle d'en-tête (programme, date, PROG_NAME / PROG_DATE / PROG_VER, blocs begin et end) inséré automatiquement à la création ou à l'ouverture d'un fichier `.rte` / `.inc` vide

## 1.1.0
- Ajout : formatage d'une sélection (`Ctrl+K Ctrl+F`) : indentation calculée sur tout le document, seules les lignes sélectionnées sont modifiées
- Ajout : blocs non équilibrés signalés dans l'onglet Problèmes (fermeture sans ouverture, bloc non refermé, `else` sans `if`, `while ... then` au lieu de `do`)
- Ajout : documentation au survol des fonctions GIS (addDocumentError, addTimeLine, attachDocumentFile, searchPartnerAIO, getBillingPreference, checkUpdateCDV, sql*, loadjson, next…) et variante GIS de `http`, `find`, `valid`, `read`, d'après le GIS Reference Guide – RTE 6.2
- Ajout : paramètres `tradexpressRte.format.maxEmptyLines` et `tradexpressRte.diagnostics.enabled`
- Indentation à la frappe : `else`, `catch`, `finally` se désindentent ; `if(` sans espace, `case`, `else` et toutes les fonctions augmentent l'indentation ; `if ... endif` sur une ligne ne l'augmente plus
- Ajout du fichier LICENSE (MIT, PREDELL SERVICES)

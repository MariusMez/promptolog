import { createPrompt, writeTags } from "../library";
import type { Tag } from "../tags";
import { INBOX } from "../types";
import { createMemoryFs } from "./memoryFs";

/** The home folder of the browser preview, with the history of a Claude Code and a Claude application that never ran. */
export const DEMO_HOME = "/home/demo";

/**
 * Invented prompts for the browser preview (`npm run dev` without Tauri).
 * The real app never loads this file.
 */
export async function createDemoFs() {
  const fs = createMemoryFs();
  const root = "/Promptolog";
  const day = 86_400_000;
  const now = Date.now();
  const today = new Date(now);
  /** A clock time some days back, as a number of days ago. */
  const on = (daysAgo: number, hours: number, minutes: number) =>
    (now - new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hours, minutes).getTime()) / day;
  // A few tags, to see them in the list and under the projects of the sidebar.
  const tags: Tag[] = [
    { id: "tbug", label: "bug", color: "red" },
    { id: "tidee", label: "idée", color: "yellow" },
    { id: "tdoc", label: "doc", color: "blue" },
  ];
  await writeTags(fs, root, tags);
  const seed: [project: string, daysAgo: number, used: boolean, body: string, tags?: string[]][] = [
    ["Facturo", 0.02, false, "Sur la page https://app.facturo.example/invoices/1842 le total TTC n'est pas recalculé quand je change le taux de TVA d'une ligne.\n\nCorrige le calcul et ajoute un test qui couvre le changement de taux.", ["tbug"]],
    ["Facturo", 0.2, false, "J'aimerais un export CSV des factures filtrées par client et par période, avec le montant HT, la TVA et le total TTC.", ["tidee"]],
    ["Facturo", 2, true, "Lors de la création manuelle d'une facture, il faudrait élargir la modal et permettre de choisir le client depuis la fiche client existante."],
    ["Facturo", 6, true, "Le PDF d'une facture doit reprendre le logo, les mentions légales et le total TTC.\nVoir https://app.facturo.example/invoices/1842/pdf"],
    ["Serveurs", 1, false, "Écris un playbook Ansible pour appliquer les mises à jour de sécurité sur tous les serveurs Ubuntu sans redémarrer en journée."],
    ["Serveurs", 4, true, "Le script de sauvegarde MySQL échoue sur le serveur de préproduction : regarde les logs et propose une correction, puis planifie la sauvegarde chaque nuit.", ["tbug"]],
    ["Serveurs", 9, true, "Génère la configuration Nginx pour le nouveau serveur avec redirection HTTPS et renouvellement automatique du certificat."],
    ["Application recettes", 3, false, "Ajoute une recherche de recettes par ingrédients disponibles, avec un filtre végétarien, dans l'application mobile."],
    ["Application recettes", 12, true, "L'écran d'accueil de l'application de recettes doit proposer les recettes de saison et celles ajoutées en favoris."],
    [INBOX, 0.5, false, "Idée : un script qui résume chaque matin les tickets ouverts la veille.", ["tidee"]],
    [INBOX, 0.1, false, "Il faudrait un export CSV des factures par client, filtré par période, avec le montant HT et le total TTC, téléchargeable depuis la liste."],
    // Older history, written in sittings at different times of day: this is what the activity page has to show.
    ["Facturo", on(2, 9, 40), true, "Ajoute un filtre par statut (brouillon, envoyée, payée) au-dessus de la liste des factures."],
    ["Facturo", on(2, 10, 5), true, "Le numéro de facture doit refuser les doublons, avec un message d'erreur sous le champ.", ["tbug"]],
    ["Serveurs", on(4, 21, 15), true, "Vérifie que la sauvegarde de la nuit se recharge bien dans une base de test, et préviens-moi si la restauration échoue."],
    ["Facturo", on(6, 11, 20), true, "Envoie un rappel par e-mail quand une facture est en retard de plus de trente jours."],
    ["Serveurs", on(9, 14, 10), true, "Documente la procédure de déploiement du nouveau serveur dans le README du dépôt d'infrastructure.", ["tdoc"]],
    ["Serveurs", on(9, 14, 45), true, "Mets en place la rotation des journaux applicatifs sur les serveurs, avec trente jours de rétention."],
    ["Application recettes", on(12, 8, 30), true, "Ajoute un minuteur par étape dans l'écran de préparation d'une recette."],
    ["Application recettes", on(23, 10, 0), true, "Propose un schéma de base de données pour les recettes, les ingrédients et les listes de courses."],
    ["Application recettes", on(23, 10, 25), true, "Écris les migrations correspondantes, avec quelques recettes d'exemple pour les tests."],
    ["Application recettes", on(23, 11, 10), true, "Permets de partager une recette avec ses ingrédients sous forme de liste de courses."],
    ["Facturo", on(31, 15, 30), true, "Refais le tableau de bord : chiffre d'affaires du mois, factures en retard et dernières factures payées."],
    ["Facturo", on(31, 16, 15), true, "Sur le tableau de bord, ajoute une courbe du chiffre d'affaires mois par mois sur un an."],
  ];
  // Prompts copied again and again, with … for what changes: they head the list of their project.
  const reusable: [project: string, daysAgo: number, body: string][] = [
    ["Facturo", 20, "Écris une issue GitHub pour cette demande, avec le contexte et les critères d'acceptation : …"],
    [INBOX, 15, "Repasse sur la page … et corrige les fautes d'orthographe, sans toucher à la mise en page."],
  ];
  for (const [project, daysAgo, body] of reusable) {
    await createPrompt(fs, root, project, body, { created: new Date(now - daysAgo * day), pinned: true, named: true });
  }
  for (const [project, daysAgo, used, body, tagged] of seed) {
    const created = new Date(now - daysAgo * day);
    await createPrompt(fs, root, project, body, {
      created,
      usedAt: used ? new Date(created.getTime() + day / 6).toISOString() : null,
      tags: tagged,
      named: true,
    });
  }

  // What Claude Code would have kept, so that the import from a tool can be tried: see lib/sources/claudeCode.ts.
  const typed: [folder: string, daysAgo: number, display: string, pasted?: string][] = [
    ["dev/facturo", 3.2, "/model"],
    ["dev/facturo", 3.1, "Ajoute la numérotation automatique des avoirs, à la suite de celle des factures, avec un préfixe AV-."],
    ["dev/facturo", 3.05, "oui"],
    ["dev/facturo", 1.4, "Le total d'un avoir doit être négatif dans l'export comptable.\n\n[Pasted text #1 +3 lines]", "AV-0012;-120,00;TVA 20 %\nAV-0013;-48,50;TVA 20 %\nAV-0014;-9,90;TVA 5,5 %"],
    ["dev/facturo", 0.3, "J'aimerais un export CSV des factures filtrées par client et par période, avec le montant HT, la TVA et le total TTC."],
    ["dev/facturo/.claude/worktrees/relances", 0.25, "Écris les tests de la relance automatique des factures en retard, y compris le cas d'un client sans adresse e-mail."],
    ["dev/serveurs", 2.6, "Ajoute au playbook une vérification de l'espace disque avant les mises à jour, et arrête tout si un disque dépasse 90 %."],
    ["dev/serveurs", 2.5, "Connecte-toi à la préproduction avec le jeton de déploiement : token=gh8dK2mPq7Lx9Zw4 puis relance la sauvegarde."],
    ["dev/serveurs", 0.2, "continue"],
    ["dev/blog-photo", 5.5, "Propose un plan d'article sur la photographie de paysage en hiver : matériel, réglages et lumière."],
    ["dev/blog-photo", 5.4, "Rédige l'introduction de l'article, en deux paragraphes, sans jargon."],
    ["clients/notaire", 4.2, "Résume les obligations de conservation des actes numérisés, avec les durées légales."],
  ];
  await fs.mkdir(`${DEMO_HOME}/.claude`);
  await fs.writeTextFile(
    `${DEMO_HOME}/.claude/history.jsonl`,
    typed
      .map(([folder, daysAgo, display, pasted], i) =>
        JSON.stringify({
          display,
          pastedContents: pasted ? { 1: { id: 1, type: "text", content: pasted } } : {},
          timestamp: Math.round(now - daysAgo * day),
          project: `${DEMO_HOME}/${folder}`,
          sessionId: `0000000${i % 3}-demo`,
        }),
      )
      .join("\n") + "\n",
  );

  // And a session of the Claude application, with a message of one of its projects: see lib/sources/claudeDesktop.ts.
  const at = (daysAgo: number) => new Date(now - daysAgo * day).toISOString();
  const said = (daysAgo: number, content: string, more = {}) => ({
    type: "user",
    entrypoint: "claude-desktop",
    cwd: `${DEMO_HOME}/dev/boutique`,
    uuid: `demo-${daysAgo}`,
    timestamp: at(daysAgo),
    message: { role: "user", content },
    ...more,
  });
  const session = [
    said(2.2, "Prépare la page produit de la boutique : photos à gauche, prix et bouton d'achat à droite."),
    said(
      1.1,
      `<wake reason="mention"><project id="chan_demo"><message from="human" trust="principal" id="cmsg_demo" sent-at="${at(1.2)}">Ajoute les frais de port selon le pays, et offre-les dès 60 € d&#39;achat.</message></project></wake>`,
      { textNotTyped: true },
    ),
  ];
  await fs.mkdir(`${DEMO_HOME}/.claude/projects/-home-demo-dev-boutique`);
  await fs.writeTextFile(`${DEMO_HOME}/.claude/projects/-home-demo-dev-boutique/demo.jsonl`, session.map((line) => JSON.stringify(line)).join("\n") + "\n");

  // And one of Cowork, in the same application, which keeps the folder the user chose in a file of its own.
  const cowork = `${DEMO_HOME}/Library/Application Support/Claude/local-agent-mode-sessions/demo/demo/local_demo`;
  await fs.mkdir(`${cowork}/.claude/projects/-sessions-demo`);
  await fs.writeTextFile(`${cowork}.json`, JSON.stringify({ userSelectedFolders: [`${DEMO_HOME}/Documents/Photos de famille`] }));
  await fs.writeTextFile(
    `${cowork}/.claude/projects/-sessions-demo/demo.jsonl`,
    JSON.stringify(said(3.4, "Trie les photos de ce dossier par année, et mets à part celles qui sont floues.", { entrypoint: "local-agent", cwd: "/sessions/demo" })) + "\n",
  );
  return fs;
}

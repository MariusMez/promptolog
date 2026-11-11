import { createPrompt } from "../library";
import { INBOX } from "../types";
import { createMemoryFs } from "./memoryFs";

/**
 * Invented prompts for the browser preview (`npm run dev` without Tauri).
 * The real app never loads this file.
 */
export async function createDemoFs() {
  const fs = createMemoryFs();
  const root = "/Promptolog";
  const day = 86_400_000;
  const now = Date.now();
  const seed: [project: string, daysAgo: number, used: boolean, body: string][] = [
    ["Facturo", 0.02, false, "Sur la page https://app.facturo.example/invoices/1842 le total TTC n'est pas recalculé quand je change le taux de TVA d'une ligne.\n\nCorrige le calcul et ajoute un test qui couvre le changement de taux."],
    ["Facturo", 0.2, false, "J'aimerais un export CSV des factures filtrées par client et par période, avec le montant HT, la TVA et le total TTC."],
    ["Facturo", 2, true, "Lors de la création manuelle d'une facture, il faudrait élargir la modal et permettre de choisir le client depuis la fiche client existante."],
    ["Facturo", 6, true, "Le PDF d'une facture doit reprendre le logo, les mentions légales et le total TTC.\nVoir https://app.facturo.example/invoices/1842/pdf"],
    ["Serveurs", 1, false, "Écris un playbook Ansible pour appliquer les mises à jour de sécurité sur tous les serveurs Ubuntu sans redémarrer en journée."],
    ["Serveurs", 4, true, "Le script de sauvegarde MySQL échoue sur le serveur de préproduction : regarde les logs et propose une correction, puis planifie la sauvegarde chaque nuit."],
    ["Serveurs", 9, true, "Génère la configuration Nginx pour le nouveau serveur avec redirection HTTPS et renouvellement automatique du certificat."],
    ["Application recettes", 3, false, "Ajoute une recherche de recettes par ingrédients disponibles, avec un filtre végétarien, dans l'application mobile."],
    ["Application recettes", 12, true, "L'écran d'accueil de l'application de recettes doit proposer les recettes de saison et celles ajoutées en favoris."],
    [INBOX, 0.5, false, "Idée : un script qui résume chaque matin les tickets ouverts la veille."],
    [INBOX, 0.1, false, "Il faudrait un export CSV des factures par client, filtré par période, avec le montant HT et le total TTC, téléchargeable depuis la liste."],
  ];
  for (const [project, daysAgo, used, body] of seed) {
    const created = new Date(now - daysAgo * day);
    await createPrompt(fs, root, project, body, {
      created,
      usedAt: used ? new Date(created.getTime() + day / 6).toISOString() : null,
      named: true,
    });
  }
  return fs;
}

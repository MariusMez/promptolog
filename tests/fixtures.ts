/** Invented prompts in the style of real ones: French, plain text, four subjects mixed together. */
export const SAMPLE: { topic: string; text: string }[] = [
  { topic: "factures", text: "Sur la page https://app.facturo.example/invoices/1842 le total TTC n'est pas recalculé quand je change le taux de TVA d'une ligne. Corrige le calcul et ajoute un test." },
  { topic: "serveurs", text: "Écris un playbook Ansible pour appliquer les mises à jour de sécurité sur tous les serveurs Ubuntu sans redémarrer en journée." },
  { topic: "factures", text: "J'aimerais un export CSV des factures filtrées par client et par période, avec le montant HT, la TVA et le total TTC." },
  { topic: "recettes", text: "Dans l'application mobile de recettes, l'écran de détail d'une recette doit afficher les ingrédients avec les quantités ajustées au nombre de portions." },
  { topic: "factures", text: "Lors de la création manuelle d'une facture, il faudrait élargir la modal et permettre de choisir le client depuis la fiche client existante." },
  { topic: "serveurs", text: "Le script de sauvegarde MySQL échoue sur le serveur de préproduction : regarde les logs et propose une correction, puis planifie la sauvegarde chaque nuit." },
  { topic: "blog", text: "Rédige un article de blog sur la photographie de paysage en hiver : matériel, réglages de l'appareil photo et conseils pour la lumière." },
  { topic: "recettes", text: "Ajoute une recherche de recettes par ingrédients disponibles, avec un filtre végétarien, dans l'application mobile." },
  { topic: "factures", text: "Sur https://app.facturo.example/customers/311 la fiche client affiche deux fois le même contact. Il faut bloquer l'ajout d'un contact déjà rattaché à un autre client." },
  { topic: "serveurs", text: "Génère la configuration Nginx pour le nouveau serveur avec redirection HTTPS et renouvellement automatique du certificat." },
  { topic: "blog", text: "Propose dix idées d'articles pour le blog de photographie, avec un titre et un plan pour chaque article." },
  { topic: "recettes", text: "L'écran d'accueil de l'application de recettes doit proposer les recettes de saison et celles ajoutées en favoris." },
  { topic: "serveurs", text: "Vérifie l'espace disque et l'état de Redis sur chaque serveur, et envoie une alerte si un disque dépasse 85 %." },
  { topic: "factures", text: "Le PDF d'une facture doit reprendre le logo, les mentions légales et le total TTC. Voir https://app.facturo.example/invoices/1842/pdf" },
  { topic: "blog", text: "Corrige l'article sur la photographie de nuit : le paragraphe sur les réglages de l'appareil photo est confus." },
  { topic: "recettes", text: "Permets de partager une recette avec la liste des ingrédients sous forme de liste de courses." },
];

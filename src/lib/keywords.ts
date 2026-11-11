import { fold } from "./text";

/**
 * Words that say nothing about a prompt's topic (French and English),
 * including the usual "please add / I would like" vocabulary of prompts.
 * Stored folded: lower case, no accents.
 */
const STOPWORDS = new Set(
  `
  avec sans dans pour par sur sous vers chez entre mais donc alors ainsi aussi encore deja tres trop plus moins
  cette cet ces celui celle ceux celles leur leurs notre nos votre vos mon mes son ses tout tous toute toutes
  etre avoir fait faire faut faudrait falloir peux peut peuvent pouvoir pourrait pourrais doit doivent devrait
  verifie verifier genere generer ecris ecrire redige rediger envoie envoyer redemarre planifie planifier
  voir regarde regarder propose proposer corrige corriger correction affiche afficher doit
  veux veut voudrais souhaite souhaiterais aimerais j'aimerais merci bonjour stp svp
  ajouter ajoute ajout modifier modifie creer cree creation mettre mets permettre permet permettre utiliser utilise
  quand comme comment pourquoi quel quelle quels quelles dont lequel laquelle parce puis apres avant pendant depuis
  actuellement maintenant ensuite enfin egalement possible possibilite niveau besoin exemple facon maniere chose
  celui-ci cela ceci etait sont soit sera serait ete elle elles nous vous ils eux lui meme memes autre autres
  chaque plusieurs quelques aucun aucune rien bien tres juste seulement vraiment simplement directement
  the and for with without from into onto that this these those there their them they then than when what which
  while where will would should could have has had been being were was are is not but can cannot please thanks
  want need make made add adds added create creates created update updates updated change changes use uses using
  also just only really about after before more less most some any each every other such very like here
  `
    .split(/\s+/)
    .filter(Boolean),
);

/** "dossiers" → "dossier", "tableaux" → "tableau": enough to match singular and plural. */
export function stem(word: string): string {
  if (word.length > 4 && /[sx]$/.test(word) && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export interface Keyword {
  /** Folded and stemmed form, used for comparing. */
  term: string;
  /** The word as written, used when a keyword becomes a group name. */
  surface: string;
}

const URL_PATTERN = /https?:\/\/[^\s"'<>)\]]+/gi;

/** Topic-bearing words of a text, in order, with repeats. URLs are ignored here. */
export function keywordsOf(text: string): Keyword[] {
  const out: Keyword[] = [];
  const clean = text.replace(URL_PATTERN, " ");
  for (const surface of clean.match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (/^\d+$/.test(surface)) continue;
    const folded = fold(surface);
    const isAcronym = surface.length >= 3 && surface === surface.toUpperCase() && /\p{L}/u.test(surface);
    if (folded.length < 4 && !isAcronym) continue;
    if (STOPWORDS.has(folded)) continue;
    const term = stem(folded);
    if (STOPWORDS.has(term)) continue;
    out.push({ term, surface });
  }
  return out;
}

/** Hosts shared by unrelated projects: they say nothing about the topic. */
const GENERIC_HOSTS = /(^|\.)(google|youtube|wikipedia|stackoverflow|stackexchange|mozilla|npmjs|localhost)(\.|$)|^(\d{1,3}\.){3}\d{1,3}$/;
const CODE_HOSTS = /^(github\.com|gitlab\.com|bitbucket\.org)$/;
const GENERIC_LABELS = new Set(["www", "app", "api", "admin", "staging", "dev", "preprod", "prod", "my", "web"]);

export interface Site {
  /** `host` or `host/owner/repo` for code hosts. */
  key: string;
  /** Short readable name: "acme" for app.acme.io, "repo" for github.com/me/repo. */
  label: string;
}

/** Web sites a text points to. Two prompts about the same site are very likely the same project. */
export function sitesOf(text: string): Site[] {
  const sites = new Map<string, Site>();
  for (const url of text.match(URL_PATTERN) ?? []) {
    let host: string;
    let path: string[];
    try {
      const parsed = new URL(url);
      host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      path = parsed.pathname.split("/").filter(Boolean);
    } catch {
      continue;
    }
    if (CODE_HOSTS.test(host)) {
      if (path.length >= 2) {
        const repo = path[1].replace(/\.git$/, "");
        sites.set(`${host}/${path[0]}/${repo}`.toLowerCase(), { key: `${host}/${path[0]}/${repo}`.toLowerCase(), label: repo });
      }
      continue;
    }
    if (!host.includes(".") || GENERIC_HOSTS.test(host)) continue;
    const labels = host.split(".");
    const label = labels.find((l) => !GENERIC_LABELS.has(l)) ?? labels[0];
    sites.set(host, { key: host, label });
  }
  return [...sites.values()];
}

const FILLER_AND_UNIT_REGEX =
  /(^|\s)(tai|ja|tai\s+vaihtoehto|vaihtoehto|maun\s+mukaan|ripaus|pieni\s+pala|muutama|pkt|prk|tkl|tl|rkl|dl|ml|l|g|kg|kpl)(\s|$)/gi;

const LEADING_AMOUNT_REGEX = /^[-0-9½¼¾⅓⅔.,/\s]+/;

const DROPPED_EXACT_REGEX = /^(yleinen|myllystä|hienonnettua|paloiteltuna)$/;

const EXACT_TAG_MAP: Record<string, string> = {
  tomaattipyre: "tomaattipyree",
  tomaattipyree: "tomaattipyree",
  tomaattipyreetä: "tomaattipyree",

  tomaattimurska: "tomaattimurska",
  tomaattimurskaa: "tomaattimurska",

  kirsikkatomaatti: "tomaatti",
  kirsikkatomaattia: "tomaatti",
  miniluumutomaatti: "tomaatti",
  miniluumutomaatteja: "tomaatti",
  tomaatti: "tomaatti",
  tomaattia: "tomaatti",
  tomaatteja: "tomaatti",

  juustoraaste: "juusto",
  juustoraastetta: "juusto",
  mozzarellajuustoraaste: "juusto",
  juusto: "juusto",
  juustoa: "juusto",

  "halla-juusto": "halloumi",
  halloumijuusto: "halloumi",
  halloumi: "halloumi",

  broileri: "kana",
  broileria: "kana",
  broilerinfilee: "kana",
  "broilerin filee": "kana",
  kana: "kana",
  kanaa: "kana",

  kananmuna: "kananmuna",
  kananmunaa: "kananmuna",
  kananmunia: "kananmuna",

  peruna: "peruna",
  perunaa: "peruna",
  perunoita: "peruna",
  varhaisperuna: "peruna",
  uuniperuna: "peruna",

  sipuli: "sipuli",
  sipulia: "sipuli",
  sipuleita: "sipuli",
  punasipuli: "sipuli",
  salottisipuli: "sipuli",

  valkosipuli: "valkosipuli",
  valkosipulia: "valkosipuli",
  valkosipulinkynsi: "valkosipuli",
  "valkosipulinkynsiä": "valkosipuli",
  "valkosipulinkynttä": "valkosipuli",

  porkkana: "porkkana",
  porkkanaa: "porkkana",
  porkkanoita: "porkkana",

  "oliiviöljy": "öljy",
  "rypsiöljy": "öljy",
  "öljy": "öljy",
  "öljyä": "öljy",
  "rypsiöljyä": "öljy",
  "oliiviöljyä": "öljy",

  voi: "voi",
  voita: "voi",
  "sulatettua voita": "voi",

  margariini: "margariini",
  margariinia: "margariini",

  suola: "suola",
  suolaa: "suola",

  mustapippuri: "mustapippuri",
  mustapippuria: "mustapippuri",
  "mustapippuria myllystä": "mustapippuri",
  pippuri: "mustapippuri",

  "vehnäjauho": "vehnäjauho",
  "vehnäjauhoja": "vehnäjauho",
  jauho: "vehnäjauho",

  kerma: "kerma",
  kermaa: "kerma",
  kuohukerma: "kerma",
  kuohukermaa: "kerma",
  kaurakerma: "kerma",
  ruokakermaa: "kerma",

  sokeri: "sokeri",
  sokeria: "sokeri",

  vaniljasokeri: "vaniljasokeri",
  vaniljasokeria: "vaniljasokeri",

  maito: "maito",
  maitoa: "maito",

  vesi: "vesi",
  "vettä": "vesi",

  leivinjauhe: "leivinjauhe",
  leivinjauhetta: "leivinjauhe",

  kaurahiutale: "kaurahiutale",
  kaurahiutaleita: "kaurahiutale",

  parmesaanijuusto: "parmesaani",
  parmesaanijuustoa: "parmesaani",
  parmesaani: "parmesaani",

  smetana: "smetana",
  smetanaa: "smetana",

  chilihiutale: "chilihiutale",
  chilihiutaleita: "chilihiutale",

  hunaja: "hunaja",
  hunajaa: "hunaja",

  fetajuusto: "fetajuusto",
  fetajuustoa: "fetajuusto",

  laakerinlehti: "laakerinlehti",
  "laakerinlehteä": "laakerinlehti",

  mascarpone: "mascarpone",
  mascarponejuustoa: "mascarpone",

  "inkivääri": "inkivääri",
  "inkivääriä": "inkivääri",
  "tuoretta inkivääriä": "inkivääri",

  "punainen paprika": "paprika",
  paprika: "paprika",

  "maalahden limppu -leipäviipaletta": "leipä",

  tuorejuusto: "tuorejuusto",
  tuorejuustoa: "tuorejuusto",

  ranskankerma: "ranskankerma",
  ranskankermaa: "ranskankerma",

  kurkku: "kurkku",
  kurkkua: "kurkku",
  kurkkuja: "kurkku",

  sitruuna: "sitruuna",
  sitruunaa: "sitruuna",

  appelsiini: "appelsiini",
  appelsiinia: "appelsiini",

  mansikka: "mansikka",
  mansikkaa: "mansikka",
  mansikoita: "mansikka",

  mustikka: "mustikka",
  mustikoita: "mustikka",

  vadelma: "vadelma",
  vadelmia: "vadelma",

  kaakaojauhe: "kaakaojauhe",
  kaakaojauhetta: "kaakaojauhe",

  "tilli": "tilli",
  "tilliä": "tilli",

  persilja: "persilja",
  persiljaa: "persilja",

  korianteri: "korianteri",
  korianteria: "korianteri",

  basilika: "basilika",
  basilikaa: "basilika",

  oregano: "oregano",
  oreganoa: "oregano",

  timjami: "timjami",
  timjamia: "timjami",

  kaneli: "kaneli",
  kanelia: "kaneli",

  chili: "chili",
  "chiliä": "chili",

  valkosipulijauhe: "valkosipulijauhe",
  valkosipulijauhetta: "valkosipulijauhe",

  sipulijauhe: "sipulijauhe",
  sipulijauhetta: "sipulijauhe",

  paprikajauhe: "paprikajauhe",
  paprikajauhetta: "paprikajauhe",
};

export function normalizeIngredientTag(rawElem: unknown): string | null {
  if (typeof rawElem !== "string") return null;

  const cleaned = rawElem
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(FILLER_AND_UNIT_REGEX, " ")
    .replace(LEADING_AMOUNT_REGEX, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || cleaned.length <= 1 || DROPPED_EXACT_REGEX.test(cleaned)) {
    return null;
  }

  const mapped = EXACT_TAG_MAP[cleaned] ?? cleaned;
  return mapped.trim() || null;
}

export function normalizeIngredientList(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const normalized = items
    .map((item) => normalizeIngredientTag(item))
    .filter((tag): tag is string => Boolean(tag));

  return Array.from(new Set(normalized)).sort((a, b) => a.localeCompare(b, "fi"));
}

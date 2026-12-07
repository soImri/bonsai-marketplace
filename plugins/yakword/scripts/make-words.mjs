#!/usr/bin/env node
// Builds src/words.js (the packed word lists) from two openly licensed inputs.
// Usage: node scripts/make-words.mjs path/to/enable1.txt path/to/en_50k.txt
//   enable1.txt  the ENABLE2K word list (public domain): every valid guess comes from it.
//   en_50k.txt   hermitdave/FrequencyWords 2018 English list (CC BY-SA 4.0), "word count" per line:
//                used only to rank how common a word is, to pick the answers.
// Answers: ENABLE five-letter words in the top of the frequency ranking, minus anything ending in "s"
// (plurals) except -ss / -us / -is, minus a drop list of crude, sensitive, proper-name and obscure words. They are shuffled
// once with a fixed seed and the order is baked into src/words.js: puzzle N is answers[N-1].
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [enablePath, freqPath] = process.argv.slice(2);
if (!enablePath || !freqPath) throw new Error("usage: make-words.mjs enable1.txt en_50k.txt");
const ANSWER_COUNT = 2650;
const SEED = 0x59414b; // "YAK"

const enable = readFileSync(enablePath, "utf8").split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter(Boolean);
const enableSet = new Set(enable);
const valid = [...new Set(enable.filter((w) => /^[a-z]{5}$/.test(w)))].sort();

// Words we never want as a daily answer: crude, sensitive or slur-adjacent, proper names and places,
// and archaic or very obscure words. They stay valid guesses wherever ENABLE has them.
const DROP = new Set(`
 abort aargh afore aggie ahold alamo amiga amour argus ariel aught baldy bally banco barmy batty begat benny biddy
 bilbo billy biter bitsy booby booty brant brent britt burke buffy bwana canst chang chico chink chino cholo cisco
 cissy clary comte coney conte costa cully culpa cuppa curie degas devon dicky didst dobby dolce donna dutch emmet
 enema erica fagin fanny fatso fayed fitch firth fritz gault ganja garth gemma genoa getup greek griff gulag hadji
 hajji hakim hallo hamza hogan holla honda horst hotch hoyle hurst hymen jacky japan jesse jenny jerry jimmy jones
 judas kelly kerry kiddy kissy kraft kraut labia laker laura lazar leary leone levin lewis liang lindy lotte louie
 louis macon mamie mamma maria mavis mayan mecca menus mille mirza momma monde mondo mongo monte mouch nance nancy
 nappy nelly odour offed pally pansy pappy paris pedro peter petit pilar ponce poppa ralph rance ratan riley rishi
 roger roman roque rouen rowan sahib saree saris santo sarin savin sayid shalt shawn shiva shoji sicko silva sissy
 sodom squaw swede swiss takin tammy taxis tesla texas thane thine titty tonga tranq trans trois weber welch welsh
 willy youse durst china hippy kiddo bimbo
 aegis aggro agora alack alway amply annul apnea artsy avant avast bairn bandy bawdy begum bendy beset bitch bloke
 boche boner boney booze boozy boson botch boyar bronc bubby bucko busby busty butch butte cabby canto carny celeb
 claro cline cooch corby credo creel curia dacha deary death dewar dhoti dildo dinar diwan dixit dobie donne dopey
 dumpy duper evert faggy fagot fatty fecal fetus ficus fixit footy forme fosse frere gammy gauss gayer genii gimpy
 gipsy gowan groat guano gypsy hissy hocus honky hooch hooey horny hosed hussy hyoid idiot iliad jammy jihad jocko
 junky kinky lamia lapis leant liana liane lifer lippy loath lusty lymph lynch mafia magus mamba mange marly masse
 matzo mensa molto mungo muzzy myrrh natty nazis neath ninny nobly nonce nubia nudie offal ostia ovary paisa panty
 pappi passe peaky pease penis pinup porno pouty prick priss prost prude pubic puked punky pussy queer quirt rajah
 raped razer rebar redid ricin ritzy rondo saith saran satyr screw scrip semen semis servo shank sheik shill siree
 skied slain slave snafu snell snook snoot solon soppy spake spank sperm spunk squab stipe sucre suing summa swamy
 swank tanto tetra tizzy tween tushy ulcer urine usury vanda veena vesta volta vomit vulva wacko wahoo walla webby
 wench wheal whist whizz whore wiggy wight wussy xenia zaire zloty drunk curse smack snuff snort rehab grope scull
 bloop blume prost hafiz soyuz weeny gored cotta croup scion twixt karat sated actin aline bonne bonny bolus bosun
 brock clave comer lacey laird lupin mater
`.split(/\s+/).filter(Boolean));

const freq = readFileSync(freqPath, "utf8").split(/\r?\n/).map((l) => l.split(" ")[0]).filter(Boolean);
const answers = [];
const seen = new Set();
for (const w of freq) {
  if (answers.length >= ANSWER_COUNT) break;
  if (!/^[a-z]{5}$/.test(w) || !enableSet.has(w) || seen.has(w)) continue;
  if (DROP.has(w)) continue;
  // No plurals or third-person verbs ("cakes", "boxes"): nothing ends in s except -ss / -us / -is words (glass, bonus, basis).
  if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) continue;
  if (/^(.)\1\1/.test(w)) continue;
  seen.add(w); answers.push(w);
}

// Fixed-seed shuffle (mulberry32 + Fisher-Yates) so puzzle order looks random but never changes.
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(SEED);
const order = answers.slice().sort();
for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }

const ansSet = new Set(order);
const extra = valid.filter((w) => !ansSet.has(w));
const out = `/* GENERATED by scripts/make-words.mjs. Do not edit.
 * Packed word lists, five letters each with no separators.
 *   YW_ANSWERS: ${order.length} common words in a fixed shuffled order: puzzle N is word N (then it repeats).
 *   YW_EXTRA:   ${extra.length} more valid guesses (sorted), so any guess is ANSWERS plus EXTRA.
 * Guess list: ENABLE2K (public domain). Answer ranking: FrequencyWords en 2018 by hermitdave (CC BY-SA 4.0).
 */
const YW_ANSWERS = "${order.join("")}";
const YW_EXTRA = "${extra.join("")}";
`;
writeFileSync(fileURLToPath(new URL("../src/words.js", import.meta.url)), out);
console.log(`answers ${order.length}, extra ${extra.length}, total valid ${order.length + extra.length}`);

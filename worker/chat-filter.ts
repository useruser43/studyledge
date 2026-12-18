// Friend room rules (owner decisions: typed chat, locked down, 2026-12-14;
// loosened 2026-12-18, because people get their codes from friends).
// Every name and message passes through here on the server; the page only
// shows text (never HTML). Blocked: links, @, swapping contact details ("add
// me", "my snap"), personal questions, strong swearing, slurs, sexual words,
// drugs and self-harm. Allowed since 2026-12-18: short numbers (scores),
// naming apps and consoles, mild swearing (not in names). Only Latin letters,
// digits, basic punctuation and emoji are allowed, so other alphabets can't be
// used to spell around the list.
// Filters miss things: rooms also have a Report button (snapshot goes to the
// owner's inbox) and end after 24 hours.

export const MAX_MESSAGE = 120;
export const MAX_NAME = 12;

export type Verdict = { ok: true; text: string } | { ok: false; why: string };

// Squared / circled / negative letter emoji (🅰 🅢 🄰 ...) read as letters.
const LETTER_BLOCKS = [0x1f130, 0x1f150, 0x1f170, 0x1f110];
const CYRILLIC: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', к: 'k', м: 'm', т: 't', в: 'b', н: 'h' };
const DIGIT_LETTERS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };
const LEET: Record<string, string> = { $: 's', '!': 'i', '|': 'i', '€': 'e', '£': 'l', '+': 't' };

function unletter(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const base = LETTER_BLOCKS.find((b) => c >= b && c < b + 26);
    out += base !== undefined ? String.fromCharCode(97 + c - base) : CYRILLIC[ch.toLowerCase()] ?? ch;
  }
  return out;
}

const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿\u{e0000}-\u{e007f}]/gu;
// What a message may contain after NFKC: Latin letters, spaces, basic
// punctuation, and emoji (with their joiners and skin tones).
const ALLOWED = /^(?:[a-zA-Z0-9#%\s.,!?'"\-:;()&*~/+=$€£|]|\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️)*$/u;

/** Lowercase words only, as a list. Leet symbols between letters count as
 *  letters ("sh!t"), long repeats shrink ("fuuuuck" → "fuuck"), and runs of
 *  single letters join up ("s n a p" → "snap"). */
function tokens(s: string, digitsAsLetters = false): string[] {
  let t = unletter(s.normalize('NFKC')).replace(INVISIBLE, '').toLowerCase();
  // "sh1t", "5nap", "a55": digits in a word with letters read as letters.
  if (digitsAsLetters) t = t.replace(/[a-z0-9]*[a-z][a-z0-9]*/g, (w) => w.replace(/\d/g, (d) => DIGIT_LETTERS[d] ?? ' '));
  t = t.normalize('NFD').replace(/\p{M}/gu, '');
  t = t.replace(/[$!|€£+](?=[a-z])/g, (c) => LEET[c] ?? c);
  t = t.replace(/[^a-z]+/g, ' ').replace(/(.)\1{2,}/g, '$1$1').trim();
  t = t.replace(/\b[a-z](?: [a-z]\b)+/g, (m) => m.replace(/ /g, ''));
  return t ? t.split(' ') : [];
}
/** Repeats squashed: "snaapchat" → "snapchat", "fuuck" → "fuck". */
const squash = (w: string) => w.replace(/(.)\1+/g, '$1');
// A word contains x, or does once repeats are squashed (only for x of 4+
// letters after squashing, so short stems don't match ordinary words).
const inside = (t: string, list: string[]) => list.some((x) => t.includes(x) || (squash(x).length >= 4 && squash(t).includes(squash(x))));

// Contact apps, and ways of asking someone to move off the site.
const CONTACT_WORDS = ['snapchat', 'instagram', 'discord', 'whatsapp', 'kik', 'telegram', 'facebook', 'messenger', 'gmail', 'hotmail', 'outlook', 'icloud', 'yahoo', 'addy', 'facetime', 'username', 'usernames', 'skype', 'venmo', 'cashapp', 'paypal', 'asl', 'hmu'];
// Fine to mention, but not as "my ..." / "your ...": that's swapping contact details.
const SWAP_WORDS = ['snap', 'sc', 'insta', 'ig', 'dc', 'fb', 'tiktok', 'roblox', 'email', 'phone number', 'cell number', 'number', 'num', 'address', 'twitter', 'reddit', 'youtube', 'twitch', 'steam', 'psn', 'user', 'gamertag', 'age'];
const OWNERS = ['my', 'your', 'ur', 'yo', 'her', 'his', 'their'];
const CONTACT_INSIDE = ['snapchat', 'instagram', 'discord', 'whatsapp', 'telegram', 'facebook', 'gmail', 'hotmail', 'facetime', 'cashapp'];
const CONTACT_PHRASES = ['text me', 'call me at', 'call me on', 'dm me', 'pm me', 'add me', 'message me', 'msg me', 'user name', 'where do you live', 'where do u live', 'where you live', 'where u live', 'what school', 'which school', 'wat school', 'how old are you', 'how old are u', 'how old r you', 'how old r u', 'how old ru', 'how old is you', 'how old you', 'how old u', 'send pic', 'send a pic', 'send me a pic', 'send pics', 'send me pics', 'send a photo', 'send me a photo', 'send selfie', 'meet up', 'meetup', 'meet me at', 'meet me in', 'meet irl', 'on snap', 'on insta', 'on ig', 'on dc', 'real name', 'last name', 'full name', 'dot com', 'dot net', 'dot org', 'g mail'];
// Digits and spelled-out digits count together: scores fit, phone numbers don't.
export const MAX_DIGITS = 4; // in one message
export const MAX_DIGITS_RECENT = 9; // from one person in two minutes (chat.ts)
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

// Swearing, slurs and sexual words. BAD_WORDS only as whole words (so "class"
// and "document" are fine); BAD_INSIDE also inside a longer word.
const BAD_WORDS = ['cum', 'cumming', 'dick', 'dicks', 'cock', 'cocks', 'sex', 'sexy', 'sexting', 'tit', 'tits', 'titty', 'titties', 'rape', 'raped', 'raping', 'rapist', 'kys', 'fk', 'fck', 'fuk', 'fuq', 'bj', 'hoe', 'hoes', 'thot', 'fag', 'fags', 'dyke', 'tranny', 'spic', 'kike', 'chink', 'gook', 'coon', 'wetback', 'beaner', 'nazi', 'hitler', 'naked', 'nude', 'horny', 'boob', 'boobs', 'kink', 'kinky', 'milf', 'stripper', 'panties', 'thong', 'sexual', 'erotic', 'orgasm', 'pedo', 'molest', 'grope', 'suicide', 'selfharm', 'weed', 'meth', 'heroin', 'vape', 'vapes', 'vaping'];
// Fine in a message, not as a name.
const NAME_WORDS = ['ass', 'asses', 'arse', 'wtf', 'stfu', 'gtfo', 'piss', 'pissed', 'bra', 'kiss', 'kissing', 'babe', 'dumbass', 'jackass', 'snap', 'sc', 'insta', 'ig', 'dc', 'fb', 'tiktok', 'roblox', 'steam', 'xbox', 'psn'];
const BAD_INSIDE = ['fuck', 'shit', 'bitch', 'cunt', 'whore', 'slut', 'bastard', 'asshole', 'nigga', 'nigger', 'niggr', 'faggot', 'fagot', 'retard', 'porn', 'pussy', 'penis', 'vagina', 'dildo', 'blowjob', 'handjob', 'masturb', 'jerkoff', 'boner', 'hentai', 'nsfw', 'killyourself', 'killurself', 'motherfuck', 'twat', 'wanker', 'bollock', 'testicle', 'genital', 'onlyfan', 'nudes', 'boobies', 'erection', 'condom', 'viagra', 'cocaine', 'pedophile'];
const BAD_PHRASES = ['kill yourself', 'kill urself', 'kill your self', 'kill ur self', 'go die', 'self harm'];

function checkTokens(t: string[]): string | null {
  const line = ' ' + t.join(' ') + ' ';
  const phrase = (list: string[]) => list.some((x) => line.includes(` ${x} `));
  if (t.some((w) => CONTACT_WORDS.includes(w) || inside(w, CONTACT_INSIDE)) || phrase(CONTACT_PHRASES) || phrase(OWNERS.flatMap((o) => SWAP_WORDS.map((w) => `${o} ${w}`))))
    return 'No contact info or personal questions in rooms.';
  if (t.some((w) => BAD_WORDS.includes(w) || inside(w, BAD_INSIDE)) || phrase(BAD_PHRASES))
    return "That word isn't allowed here.";
  return null;
}
const checkWords = (raw: string) => checkTokens(tokens(raw)) ?? checkTokens(tokens(raw, true));

/** Digits in a message, written as digits or as words. */
export const digitCount = (text: string) =>
  (text.match(/\d/g)?.length ?? 0) + tokens(text).filter((w) => NUMBER_WORDS.includes(w)).length;

/** A chat message: returns the text to send, or why it was blocked. */
export function checkMessage(input: unknown): Verdict {
  if (typeof input !== 'string') return { ok: false, why: 'Empty message.' };
  const text = input.normalize('NFKC').replace(INVISIBLE, (c) => (c === '‍' || c === '️' ? c : '')).replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, why: 'Empty message.' };
  if ([...text].length > MAX_MESSAGE) return { ok: false, why: `Keep it under ${MAX_MESSAGE} characters.` };
  if (digitCount(text) > MAX_DIGITS) return { ok: false, why: 'No long numbers in rooms.' };
  // Links: a dot straight before a web ending ("cool.com", "t.me"), or a spaced
  // or comma'd one for endings that aren't ordinary words ("cool , com"). So
  // "hi, me too" and "ok. be right back" are fine.
  if (/@|www\b|https?:/i.test(text) || /[a-z0-9]\s?\.(com|net|org|gg|io|ly|me|co|app|xyz|tv|be|link|site|us|uk|ca|ru|cc|info|live|to)\b/i.test(text) || /[a-z0-9]\s*[.,]\s*(com|org|xyz)\b/i.test(text) || /[a-z0-9]{2,}\.[a-z]{2,}/i.test(text))
    return { ok: false, why: 'No links or @ in rooms.' };
  if (/[a-z]\s*#\s*\d{3,}/i.test(text) || /\d\s+(?:[a-z]+\s+){1,2}(?:street|st|avenue|ave|rd|blvd|ln)\b/i.test(text))
    return { ok: false, why: 'No contact info or personal questions in rooms.' };
  if (!ALLOWED.test(text)) return { ok: false, why: 'Only plain letters, numbers and emoji.' };
  const bad = checkWords(text);
  return bad ? { ok: false, why: bad } : { ok: true, text };
}

/** A display name: 2–12 letters (single spaces allowed), passes the word rules. */
export function checkName(input: unknown): Verdict {
  if (typeof input !== 'string') return { ok: false, why: 'Pick a name.' };
  const name = input.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!/^[A-Za-z]+(?: [A-Za-z]+)?$/.test(name) || name.length < 2 || name.length > MAX_NAME)
    return { ok: false, why: `Names are 2–${MAX_NAME} letters, nothing else.` };
  const bad = checkWords(name);
  if (bad || tokens(name).some((w) => NAME_WORDS.includes(w))) return { ok: false, why: "That name isn't allowed." };
  return { ok: true, text: name.replace(/\b[a-z]/g, (c) => c.toUpperCase()) };
}

// Friend room rules (owner decision 2026-12-14: typed chat, locked down).
// Every name and message passes through here on the server; the page only
// shows text (never HTML). Blocked: any number, links, @ and #, contact apps
// and "add me / text me" talk, personal questions, swearing, slurs and sexual
// words. Only Latin letters, basic punctuation and emoji are allowed, so other
// alphabets can't be used to spell around the list.
// Filters miss things: rooms also have a Report button (snapshot goes to the
// owner's inbox) and end after 24 hours.

export const MAX_MESSAGE = 120;
export const MAX_NAME = 12;

export type Verdict = { ok: true; text: string } | { ok: false; why: string };

// Squared / circled / negative letter emoji (🅰 🅢 🄰 ...) read as letters.
const LETTER_BLOCKS = [0x1f130, 0x1f150, 0x1f170, 0x1f110];
const CYRILLIC: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', к: 'k', м: 'm', т: 't', в: 'b', н: 'h' };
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
const ALLOWED = /^(?:[a-zA-Z\s.,!?'"\-:;()&*~/+=$€£|]|\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️)*$/u;

/** Lowercase words only, as a list. Leet symbols between letters count as
 *  letters ("sh!t"), long repeats shrink ("fuuuuck" → "fuuck"), and runs of
 *  single letters join up ("s n a p" → "snap"). */
function tokens(s: string): string[] {
  let t = unletter(s.normalize('NFKC')).replace(INVISIBLE, '').toLowerCase();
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
const CONTACT_WORDS = ['snap', 'snapchat', 'sc', 'insta', 'instagram', 'ig', 'discord', 'dc', 'whatsapp', 'kik', 'telegram', 'facebook', 'fb', 'messenger', 'tiktok', 'roblox', 'gmail', 'hotmail', 'outlook', 'icloud', 'yahoo', 'email', 'emails', 'phone', 'cell', 'number', 'numbers', 'num', 'addy', 'address', 'facetime', 'username', 'usernames', 'skype', 'zoom', 'twitter', 'reddit', 'youtube', 'twitch', 'steam', 'xbox', 'psn', 'venmo', 'cashapp', 'paypal', 'asl', 'hmu', 'irl'];
const CONTACT_INSIDE = ['snapchat', 'instagram', 'discord', 'whatsapp', 'telegram', 'facebook', 'tiktok', 'gmail', 'hotmail', 'facetime', 'cashapp'];
const CONTACT_PHRASES = ['text me', 'call me', 'dm me', 'pm me', 'add me', 'message me', 'msg me', 'my user', 'user name', 'where do you live', 'where do u live', 'where you live', 'where u live', 'what school', 'which school', 'wat school', 'how old', 'whats your age', 'what is your age', 'ur age', 'your age', 'send pic', 'send a pic', 'send me a pic', 'send pics', 'send me pics', 'send a photo', 'send me a photo', 'send selfie', 'meet up', 'meetup', 'meet me', 'real name', 'last name', 'full name', 'dot com', 'dot net', 'dot org', 'g mail'];
// Spelled-out phone numbers: four or more number words in one message.
const NUMBER_WORDS = ['zero', 'oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'hundred', 'thousand'];

// Swearing, slurs and sexual words. BAD_WORDS only as whole words (so "class"
// and "document" are fine); BAD_INSIDE also inside a longer word.
const BAD_WORDS = ['ass', 'asses', 'arse', 'cum', 'cumming', 'dick', 'dicks', 'cock', 'cocks', 'sex', 'sexy', 'sexting', 'tit', 'tits', 'titty', 'titties', 'rape', 'raped', 'raping', 'rapist', 'kys', 'stfu', 'gtfo', 'wtf', 'fk', 'fck', 'fuk', 'fuq', 'bj', 'hoe', 'hoes', 'thot', 'piss', 'pissed', 'fag', 'fags', 'dyke', 'tranny', 'spic', 'kike', 'chink', 'gook', 'coon', 'wetback', 'beaner', 'nazi', 'hitler', 'naked', 'nude', 'horny', 'boob', 'boobs', 'kink', 'kinky', 'milf', 'stripper', 'bra', 'panties', 'thong', 'kiss', 'kissing', 'babe', 'sexual', 'erotic', 'orgasm', 'pedo', 'molest', 'grope', 'suicide', 'selfharm', 'weed', 'meth', 'heroin', 'vape', 'vapes', 'vaping'];
const BAD_INSIDE = ['fuck', 'shit', 'bitch', 'cunt', 'whore', 'slut', 'bastard', 'asshole', 'dumbass', 'jackass', 'nigga', 'nigger', 'niggr', 'faggot', 'fagot', 'retard', 'porn', 'pussy', 'penis', 'vagina', 'dildo', 'blowjob', 'handjob', 'masturb', 'jerkoff', 'boner', 'hentai', 'nsfw', 'killyourself', 'killurself', 'motherfuck', 'twat', 'wanker', 'bollock', 'testicle', 'genital', 'onlyfan', 'nudes', 'boobies', 'erection', 'condom', 'viagra', 'cocaine', 'pedophile'];
const BAD_PHRASES = ['kill yourself', 'kill urself', 'kill your self', 'kill ur self', 'go die', 'self harm'];

function checkWords(raw: string): string | null {
  const t = tokens(raw);
  const line = ' ' + t.join(' ') + ' ';
  const phrase = (list: string[]) => list.some((x) => line.includes(` ${x} `));
  if (t.some((w) => CONTACT_WORDS.includes(w) || inside(w, CONTACT_INSIDE)) || phrase(CONTACT_PHRASES))
    return 'No contact info, apps or personal questions in rooms.';
  if (t.some((w) => BAD_WORDS.includes(w) || inside(w, BAD_INSIDE)) || phrase(BAD_PHRASES))
    return "That word isn't allowed here.";
  if (t.filter((w) => NUMBER_WORDS.includes(w)).length >= 4) return 'No numbers in rooms.';
  return null;
}

/** A chat message: returns the text to send, or why it was blocked. */
export function checkMessage(input: unknown): Verdict {
  if (typeof input !== 'string') return { ok: false, why: 'Empty message.' };
  const text = input.normalize('NFKC').replace(INVISIBLE, (c) => (c === '‍' || c === '️' ? c : '')).replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, why: 'Empty message.' };
  if ([...text].length > MAX_MESSAGE) return { ok: false, why: `Keep it under ${MAX_MESSAGE} characters.` };
  if (/\p{N}/u.test(text) || /[①-⓿❶-➓㈠-㉟]/.test(input)) return { ok: false, why: 'No numbers in rooms.' };
  if (/[@#]/.test(text) || /[a-z]\s*[.,]\s*(com|net|org|gg|io|ly|me|co|app|xyz|tv|be|link|site|us|uk|ca|ru|cc|info|live|to)\b/i.test(text) || /[a-z]{2,}\.[a-z]{2,}/i.test(text))
    return { ok: false, why: 'No links or @ in rooms.' };
  if (!ALLOWED.test(text)) return { ok: false, why: 'Only plain letters and emoji.' };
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
  if (bad) return { ok: false, why: "That name isn't allowed." };
  return { ok: true, text: name.replace(/\b[a-z]/g, (c) => c.toUpperCase()) };
}

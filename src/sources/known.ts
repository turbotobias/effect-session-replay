/**
 * The hosts, apps and words that name a source, by channel: what `./source.ts` looks a referrer or a `utm_source` up
 * in. A word with a dot is a host, and stands for every host under it, or an Android app's package, which is what its
 * referrer says (`android-app://com.slack`); one without is what campaign tags call it. A source's own name is always
 * one of its words. Small on purpose: a host it does not know is another site, by its own name.
 *
 * Read on the server and in a product's console, never in a visitor's page.
 */
import * as Arr from 'effect/Array'
import * as HashMap from 'effect/HashMap'
import * as Record from 'effect/Record'
import * as Str from 'effect/String'

import type { TNamedChannel } from './shape'

type TKnownChannel = Exclude<TNamedChannel, 'site' | 'ads'>

const KNOWN: { readonly [C in TKnownChannel]: Readonly<Record<string, ReadonlyArray<string>>> } = {
  search: {
    Google: ['google.com', 'images.google.com', 'lens.google.com', 'com.google.android.googlequicksearchbox', 'gbp', 'gmb'],
    Bing: ['bing.com'],
    DuckDuckGo: ['duckduckgo.com', 'com.duckduckgo.mobile.android', 'ddg'],
    Yahoo: ['search.yahoo.com'],
    Brave: ['search.brave.com'],
    Ecosia: ['ecosia.org'],
    Kagi: ['kagi.com'],
    Startpage: ['startpage.com'],
    Qwant: ['qwant.com'],
    Yandex: ['yandex.com', 'ya.ru'],
    Baidu: ['baidu.com'],
    Naver: ['search.naver.com'],
    Sogou: ['sogou.com'],
    Seznam: ['search.seznam.cz'],
  },
  ai: {
    ChatGPT: ['chatgpt.com', 'openai.com', 'com.openai.chatgpt', 'openai'],
    Claude: ['claude.ai', 'claude.com', 'com.anthropic.claude'],
    Perplexity: ['perplexity.ai', 'ai.perplexity.app.android'],
    Gemini: ['gemini.google.com', 'bard.google.com', 'com.google.android.apps.bard'],
    Copilot: ['copilot.microsoft.com', 'copilot.com', 'copilot.cloud.microsoft'],
    Grok: ['grok.com', 'x.ai'],
    DeepSeek: ['deepseek.com'],
    Mistral: ['chat.mistral.ai'],
    'Meta AI': ['meta.ai'],
    'You.com': ['you.com'],
    Poe: ['poe.com'],
    Kimi: ['kimi.com', 'kimi.moonshot.cn'],
    Qwen: ['chat.qwen.ai'],
  },
  social: {
    LinkedIn: ['linkedin.com', 'lnkd.in', 'com.linkedin.android'],
    X: ['x.com', 'twitter.com', 't.co', 'com.twitter.android', 'twitter'],
    Facebook: ['facebook.com', 'fb.com', 'fb.me', 'com.facebook.katana', 'fb'],
    Instagram: ['instagram.com', 'com.instagram.android', 'ig'],
    Threads: ['threads.com', 'threads.net', 'com.instagram.barcelona'],
    Bluesky: ['bsky.app', 'bsky'],
    Mastodon: ['mastodon.social', 'mastodon.online', 'org.joinmastodon.android'],
    Reddit: ['reddit.com', 'redd.it', 'com.reddit.frontpage'],
    'Hacker News': ['news.ycombinator.com', 'hackernews', 'hn'],
    'Product Hunt': ['producthunt.com', 'producthunt'],
    YouTube: ['youtube.com', 'youtu.be', 'com.google.android.youtube', 'yt'],
    TikTok: ['tiktok.com'],
    Pinterest: ['pinterest.com', 'pin.it'],
    Snapchat: ['snapchat.com'],
    Strava: ['strava.com', 'com.strava'],
    Quora: ['quora.com'],
    Pantip: ['pantip.com'],
    VK: ['vk.com'],
    Weibo: ['weibo.com', 'weibo.cn'],
    Xiaohongshu: ['xiaohongshu.com', 'xhslink.com', 'rednote'],
  },
  messaging: {
    WhatsApp: ['whatsapp.com', 'wa.me', 'com.whatsapp', 'wa'],
    Messenger: ['messenger.com', 'm.me', 'com.facebook.orca'],
    LINE: ['line.me', 'lin.ee', 'jp.naver.line.android'],
    Telegram: ['telegram.org', 't.me', 'org.telegram.messenger'],
    WeChat: ['weixin.qq.com', 'wechat.com', 'com.tencent.mm'],
    Slack: ['slack.com', 'com.slack'],
    Discord: ['discord.com', 'discordapp.com', 'com.discord'],
    Teams: ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft', 'com.microsoft.teams'],
    'Google Chat': ['chat.google.com'],
    Signal: ['signal.org', 'org.thoughtcrime.securesms'],
    KakaoTalk: ['com.kakao.talk', 'kakao'],
    Zalo: ['zalo.me', 'com.zing.zalo'],
    Viber: ['viber.com', 'com.viber.voip'],
    SMS: ['com.google.android.apps.messaging'],
  },
  email: {
    Gmail: ['mail.google.com', 'com.google.android.gm'],
    Outlook: ['outlook.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft', 'com.microsoft.office.outlook'],
    'Yahoo Mail': ['mail.yahoo.com'],
    'iCloud Mail': ['icloud.com'],
    'Proton Mail': ['mail.proton.me', 'protonmail'],
    Fastmail: ['fastmail.com'],
    HEY: ['hey.com'],
    'Zoho Mail': ['mail.zoho.com'],
    Newsletter: [],
    Email: ['e-mail', 'mail'],
    Mailchimp: ['list-manage.com', 'campaign-archive.com'],
  },
}

/** A source the table knows: its channel and its name. */
// effect-allow(prefer-schema): this table's own rows, constants of ours, never decoded
export type TKnown = { readonly channel: TKnownChannel; readonly name: string }

/** Every word, to what it names. */
const WORDS: HashMap.HashMap<string, TKnown> = /* @__PURE__ */ (() =>
  HashMap.fromIterable(
    Arr.flatMap(Record.toEntries(KNOWN), ([channel, sources]) =>
      Arr.flatMap(Record.toEntries(sources), ([name, words]) =>
        Arr.map([Str.toLowerCase(name), ...words], (word) => [word, { channel, name }] as const),
      ),
    ),
  ))()

/** The hosts that stand for themselves alone: what else is under them is other things (`docs.google.com` is no search). */
const ALONE: ReadonlyArray<string> = ['google.com']

/** What a word names, said as campaign tags say it: `Facebook`, `fb`, `chatgpt.com`. */
export const known_word = (word: string) => HashMap.get(WORDS, word)

/** The names a host stands under, its own first: `l.facebook.com`, `facebook.com`. */
const names_of = (host: string): ReadonlyArray<string> => {
  const parts = Str.split(host, '.')
  return Arr.filter(
    Arr.map(parts, (_, at) => Arr.join(Arr.drop(parts, at), '.')),
    (name) => name === host || (name.includes('.') && !Arr.contains(ALONE, name)),
  )
}

/** A brand's host in one country, as its main one: `www.google.co.th` is `www.google.com`. */
const COUNTRY = /(^|\.)(google|yahoo|yandex|pinterest)\.(?:com?\.)?[a-z]{2,3}$/

/** What a host names: its own, or the nearest it stands under. */
export const known_host = (host: string) => Arr.findFirst(names_of(host.replace(COUNTRY, '$1$2.com')), known_word)

import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha } from '../data/zambiaBoard';
import { BotPersonality, ChatMessage, ColorGroup, GameState, Player } from '../types/game';
import { hasFullColorSet } from './gameEngine';

export const BOT_PERSONALITIES: readonly BotPersonality[] = [
  'shark',
  'diplomat',
  'gambler',
  'accountant',
  'showboat',
  'underdog',
] as const;

export interface BotPersonalityTraits {
  /** Multiplier applied to auction max bid */
  bidMultiplier: number;
  /** Delta applied to cash reserve floors (Kwacha) */
  reserveDelta: number;
  /** Delta applied to trade acceptance threshold (positive = tougher) */
  tradeThresholdDelta: number;
  /** Delta applied to house-building cash buffer (Kwacha) */
  buildBufferDelta: number;
  /** Multiplier applied to late-game Jail danger threshold (lower = hides sooner) */
  jailDangerMultiplier: number;
  /** Delta applied to proactive trade cooldown turns */
  proactiveTradeCooldownDelta: number;
}

export const BOT_PERSONALITY_TRAITS: Record<BotPersonality, BotPersonalityTraits> = {
  shark: {
    bidMultiplier: 1.08,
    reserveDelta: -150,
    tradeThresholdDelta: 0.04,
    buildBufferDelta: -200,
    jailDangerMultiplier: 1.0,
    proactiveTradeCooldownDelta: 0,
  },
  diplomat: {
    bidMultiplier: 1.0,
    reserveDelta: 100,
    tradeThresholdDelta: -0.05,
    buildBufferDelta: 0,
    jailDangerMultiplier: 1.0,
    proactiveTradeCooldownDelta: -1,
  },
  gambler: {
    bidMultiplier: 1.07,
    reserveDelta: -300,
    tradeThresholdDelta: -0.02,
    buildBufferDelta: -150,
    jailDangerMultiplier: 1.25,
    proactiveTradeCooldownDelta: 0,
  },
  accountant: {
    bidMultiplier: 0.94,
    reserveDelta: 350,
    tradeThresholdDelta: 0.03,
    buildBufferDelta: 350,
    jailDangerMultiplier: 0.85,
    proactiveTradeCooldownDelta: 0,
  },
  showboat: {
    bidMultiplier: 1.05,
    reserveDelta: -100,
    tradeThresholdDelta: 0.01,
    buildBufferDelta: -300,
    jailDangerMultiplier: 1.1,
    proactiveTradeCooldownDelta: 0,
  },
  underdog: {
    bidMultiplier: 0.99,
    reserveDelta: 0,
    tradeThresholdDelta: -0.02,
    buildBufferDelta: 100,
    jailDangerMultiplier: 0.95,
    proactiveTradeCooldownDelta: 0,
  },
};

export function getBotPersonality(player: Player | undefined): BotPersonality {
  if (player?.botPersonality) return player.botPersonality;
  if (!player) return 'diplomat';
  let hash = 0;
  for (let i = 0; i < player.id.length; i++) {
    hash = (hash * 31 + player.id.charCodeAt(i)) >>> 0;
  }
  return BOT_PERSONALITIES[hash % BOT_PERSONALITIES.length];
}

export function getPersonalityTraits(player: Player | undefined): BotPersonalityTraits {
  return BOT_PERSONALITY_TRAITS[getBotPersonality(player)];
}

/**
 * Ensures older saved local matches (created before bot personalities existed)
 * receive unique personalities for every bot player on resume.
 */
export function ensureBotPersonalities(state: GameState): GameState {
  const missingAny = state.players.some((p) => p.isBot && !p.botPersonality);
  if (!missingAny && Array.isArray(state.chat)) return state;

  const used = new Set<BotPersonality>(
    state.players
      .map((p) => p.botPersonality)
      .filter((bp): bp is BotPersonality => Boolean(bp)),
  );
  const available = BOT_PERSONALITIES.filter((bp) => !used.has(bp));
  let poolIdx = 0;

  const players = state.players.map((p) => {
    if (!p.isBot || p.botPersonality) return p;
    const assigned =
      available[poolIdx] ?? BOT_PERSONALITIES[poolIdx % BOT_PERSONALITIES.length];
    poolIdx += 1;
    return { ...p, botPersonality: assigned };
  });

  return {
    ...state,
    players,
    chat: Array.isArray(state.chat) ? state.chat : [],
  };
}

let chatSeq = 0;
export function makeChatMessage(
  senderName: string,
  senderColor: string,
  text: string,
  isReaction = false,
): ChatMessage {
  chatSeq += 1;
  return {
    id: `chat-${Date.now()}-${chatSeq}-${Math.random().toString(36).slice(2, 6)}`,
    senderName,
    senderColor,
    text,
    isReaction,
    timestamp: Date.now(),
  };
}

function makeBotMsg(bot: Player, text: string): ChatMessage {
  return makeChatMessage(bot.name, bot.token.color, text, false);
}

type LineVars = Record<string, string | number | undefined>;

function formatTemplate(template: string, vars: LineVars): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const val = vars[key];
    return val !== undefined ? String(val) : '';
  });
}

function pickLine(
  templates: readonly string[],
  vars: LineVars,
  recentTexts: string[],
): string {
  const rendered = templates.map((t) => formatTemplate(t, vars));
  const recentSet = new Set(recentTexts.slice(-28));
  const fresh = rendered.filter((line) => !recentSet.has(line));
  const pool = fresh.length > 0 ? fresh : rendered;
  return pool[Math.floor(Math.random() * pool.length)];
}

function pickRandom<T>(items: readonly T[]): T | null {
  if (items.length === 0) return null;
  return items[Math.floor(Math.random() * items.length)];
}

function getActiveBots(state: GameState, excludeIds: string[] = []): Player[] {
  const excluded = new Set(excludeIds);
  return state.players.filter((p) => p.isBot && !p.bankrupt && !excluded.has(p.id));
}

function groupLabel(group: ColorGroup | undefined): string {
  if (!group) return 'province';
  return COLOR_GROUP_META[group]?.label ?? group;
}

/* ============================================================================
 * PERSONALITY VOICE BANKS (Tabletop Monopoly banter + subtle Zambian flavor)
 * ============================================================================ */

type VoiceBank = Record<BotPersonality, readonly string[]>;

const GAME_START_LINES: VoiceBank = {
  shark: [
    'Hope everyone brought extra Kwacha—I am not playing nice today.',
    'Time to corner the board. Who wants to go bankrupt first?',
    'No mercy on this table. Every town is fair game.',
  ],
  diplomat: [
    'Good luck everyone! My door is always open for a fair swap.',
    'Fresh table, fresh Kwacha. Let us keep the deals civilized, eh?',
    'May the best negotiator win—ready to talk business whenever you are.',
  ],
  gambler: [
    'Feeling lucky tonight! Let the dice fly!',
    'High stakes, hot dice—watch me turn K15,000 into an empire.',
    'Roll them! Fortune favors the bold on this board.',
  ],
  accountant: [
    'Margins are tight, cash flow is king. Let the audit begin.',
    'Starting balance K15,000. Let us see who actually budgets properly.',
    'I have already priced out the best ROI provinces. Good luck.',
  ],
  showboat: [
    'Clear the runway, folks—the future tycoon of Lusaka has arrived!',
    'Get your cameras ready, I am putting hotels all over this map.',
    'Look sharp, everyone! Tonight is my championship run.',
  ],
  underdog: [
    'Count me out if you want, that is how I like it.',
    'Just here to survive the rent and steal a win at the end!',
    'Easy does it—every empire starts with one humble town.',
  ],
};

const BUY_LINES: VoiceBank = {
  shark: [
    '{space} is mine. Good luck getting it off me.',
    'Locked down {space} for {amount}. One step closer to owning this table.',
    'Sharp pickup—{space} is officially off the market.',
  ],
  diplomat: [
    'Happy to invest in {space}. Always open to talk if you need it later!',
    'Picked up {space} for {amount}. A solid addition to the portfolio.',
    'Welcome to my portfolio, {space}. Nice neighborhood too.',
  ],
  gambler: [
    'Bought {space} without even blinking! Go big or go home.',
    '{amount} for {space}? Easy call—betting it pays off tenfold.',
    'All in on {space}! Come land on it, I dare you.',
  ],
  accountant: [
    'Acquired {space} at {amount}. The long-term yield checks out.',
    '{space} fits the budget cleanly. Sensible acquisition.',
    'Logged {space} on the balance sheet. Good value per Kwacha.',
  ],
  showboat: [
    'Boom! {space} now belongs to the boss!',
    'Put my name in gold on {space}—worth every single Kwacha!',
    'Another jewel in the crown: {space} is mine!',
  ],
  underdog: [
    'Snagged {space} before anyone else could grab it!',
    'Small steps—{space} is mine and I am already feeling better.',
    'Not bad! {space} for {amount} keeps me in the race.',
  ],
};

const MONOPOLY_LINES: VoiceBank = {
  shark: [
    'Full {group} set locked in! Hope you all have deep pockets.',
    'That completes {group}. Now the real squeeze begins.',
    '{group} is mine. Houses going up next—brace yourselves.',
  ],
  diplomat: [
    'Completed the {group} set! Nothing personal, just good business.',
    'All of {group} secured. Let us see what a few careful developments can do.',
    'Finally unified {group}—that is a copper-solid set.',
  ],
  gambler: [
    'JACKPOT! Full {group} monopoly! Time to stack houses and pray you land here!',
    'Hit the {group} sweep! The dice gods are smiling on me!',
    'Completed {group}! Double rent already and I am just warming up!',
  ],
  accountant: [
    'Full {group} color group achieved. Rent multiplier is now active.',
    '{group} consolidation complete. Preparing capital for development.',
    'All {group} deeds accounted for. The cash-flow curve turns up from here.',
  ],
  showboat: [
    'Ladies and gentlemen, behold the complete {group} empire!',
    'Full {group} set! Somebody roll a red carpet onto this board!',
    'I own ALL of {group}! You might as well hand over your Kwacha now!',
  ],
  underdog: [
    'Wait—I actually completed {group}?! Nobody panic, I am dangerous now!',
    'Look who just finished {group}! Never sleep on the underdog!',
    'Full {group} set! From surviving to thriving!',
  ],
};

const MONOPOLY_RIVAL_LINES: VoiceBank = {
  shark: [
    'Not if I bankrupt you before you build on {group}, {player}.',
    'Enjoy {group} while you can, {player}—I am coming for the rest of the board.',
  ],
  diplomat: [
    'Well played, {player}. That {group} set is going to be formidable.',
    'Congrats on {group}, {player}—just go easy on the hotels, please!',
  ],
  gambler: [
    'Eish, {player} got {group}! Dice, please jump right over that side!',
    'Bold move on {group}, {player}. Let us see if anyone actually lands there!',
  ],
  accountant: [
    'Noted: avoid {player}\'s {group} stretch at all costs.',
    'That {group} monopoly raises board risk significantly, {player}.',
  ],
  showboat: [
    'Cute {group} set, {player}, just wait until you see what I build next!',
    'Alright {player}, I will admit {group} looks shiny—still not beating me!',
  ],
  underdog: [
    'Uh oh... {player} has all of {group}. Time to pray for big rolls.',
    'Eish! {group} belongs to {player} now. Everybody hold onto your Kwacha!',
  ],
};

const RENT_LANDLORD_LINES: VoiceBank = {
  shark: [
    'Thanks for the {amount}, {rival}. {space} sends its regards.',
    'Pay up, {rival}! {amount} straight into my pocket.',
    'Welcome to {space}, {rival}—that will be {amount}, cash only.',
  ],
  diplomat: [
    'Appreciate the visit to {space}, {rival}. {amount} received with thanks.',
    'Lovely seeing you at {space}, {rival}! Hope {amount} was not too steep.',
    'Business is business, {rival}—thank you for the {amount}.',
  ],
  gambler: [
    'Cha-ching! {rival} walked right into {space} for {amount}!',
    'Yes!! {amount} from {rival}! That bet on {space} just paid off!',
    'Right on cue, {rival}! Thanks for funding my next roll with {amount}!',
  ],
  accountant: [
    'Rent invoice settled: {amount} from {rival} for {space}. Right on schedule.',
    'Healthy return on {space}—{amount} added to reserves.',
    'Thank you, {rival}. {amount} improves my quarterly projection.',
  ],
  showboat: [
    'BOOM! {rival} just dropped {amount} at {space}! The crowd goes wild!',
    'Step right up, {rival}, and pay the {amount} VIP fee at {space}!',
    '{amount}?! {space} is printing Kwacha today!',
  ],
  underdog: [
    'Whoa, {amount} from {rival}?! {space} is actually carrying me!',
    'Thank you, {rival}! That {amount} is pure lifeline right now.',
    'Every Kwacha counts—cheers for the {amount} at {space}, {rival}!',
  ],
};

const RENT_VICTIM_LINES: VoiceBank = {
  shark: [
    'Enjoy that {amount}, {rival}. I am taking it back with interest.',
    'Tch. {amount} at {space}? Keep it warm for me, {rival}.',
    'Fine, take the {amount}. You are still not winning this table, {rival}.',
  ],
  diplomat: [
    'Ouch, {space} got me for {amount}. Well earned, {rival}.',
    'Fair is fair, {rival}—here is your {amount}. Nice spot you have at {space}.',
    'Steep stay at {space}! {amount} sent over, {rival}.',
  ],
  gambler: [
    'Eish! Of all 40 spaces, I hit {space} for {amount}!',
    'Brutal roll! {amount} gone to {rival}—I will win it back next turn!',
    'Painful {amount} hit! The dice owe me a favor after that one.',
  ],
  accountant: [
    '{amount} outflow to {rival} at {space}. That hurts the cash buffer.',
    'Unfortunate variance—{amount} deducted for {space}. Rebalancing.',
    'Ouch. {amount} is well above my target rent expense this round.',
  ],
  showboat: [
    'Agh! {amount} at {space}?! Consider it a charitable donation, {rival}!',
    'Nooo, not {space}! {rival}, you owe me dinner after taking {amount}!',
    'Take the {amount}, {rival}—a true champion bounces right back!',
  ],
  underdog: [
    'Eish, {amount}?! My wallet just cried out loud.',
    'Why do my dice always love {rival}\'s {space}?! There goes {amount}...',
    'Still standing after a {amount} hit! Barely, though.',
  ],
};

const BUILD_LINES: VoiceBank = {
  shark: [
    'New build on {space}. Land here at your own risk.',
    'Upgrading {space}—time to turn up the rent pressure.',
    'Another {unit} on {space}. Who is feeling brave?',
  ],
  diplomat: [
    'Invested in a {unit} at {space}. Developing the province nicely!',
    'Upgraded {space} with a fresh {unit}. Visitors always welcome.',
    'Careful growth—one more {unit} on {space}.',
  ],
  gambler: [
    'Stacking a {unit} on {space}! Going for the knockout blow!',
    'Poured Kwacha into a {unit} at {space}—come roll into my trap!',
    'All-in build on {space}! Let us make this board spicy!',
  ],
  accountant: [
    'Capital deployed: added a {unit} to {space} for optimal rent yield.',
    'Upgrading {space}—the marginal return on this {unit} is strong.',
    'Balanced development on {space}. Numbers look solid.',
  ],
  showboat: [
    'Look at that brand new {unit} on {space}! Pure luxury!',
    'Upgraded {space} with a {unit}! Five-star rates only from now on!',
    'Skyline growing at {space}! Try not to stare when you pay rent!',
  ],
  underdog: [
    'Look at me building a {unit} on {space}! Moving up in the world!',
    'Scraped together enough for a {unit} on {space}—watch out now!',
    'One {unit} at a time on {space}. Slow and steady!',
  ],
};

const BUILD_RIVAL_LINES: VoiceBank = {
  shark: [
    'Cute {unit} on {space}, {player}. I am still going to roll right past it.',
    'Spending all your cash on {space}, {player}? Bold.',
  ],
  diplomat: [
    '{space} is looking pricey now, {player}. I will be taking the scenic route around it.',
    'Nice development on {space}, {player}—my budget is nervous!',
  ],
  gambler: [
    'Ooh, a {unit} on {space}! Now the stakes are real!',
    'Eish, {space} is getting scary, {player}. Dice, do not fail me!',
  ],
  accountant: [
    'Rent exposure on {space} just jumped. Updating my risk map.',
    'Noted, {player}—{space} is now a high-cost zone.',
  ],
  showboat: [
    'Whoa, {player} is building on {space}! Finally some real competition!',
    'Not bad, {player}, though my properties still have better curb appeal.',
  ],
  underdog: [
    'Please tell me I do not have to cross {space} next turn...',
    'Eish! {player} put a {unit} on {space}. Everybody panic!',
  ],
};

const JAIL_LINES: VoiceBank = {
  shark: [
    'Locked up? Fine—gives me time to plan my next takeover.',
    'Jail cannot save any of you from my properties.',
    'I will be out before you know it. Watch your backs.',
  ],
  diplomat: [
    'A brief misunderstanding with the authorities. I will sort this out shortly.',
    'Taking a short break in Jail—still collecting rent, at least!',
    'Well, that slows me down. Good luck out there while I sit tight.',
  ],
  gambler: [
    'No way! Straight to Jail right when my dice were heating up!',
    'Eish, busted! Get me out of here, I need to roll!',
    'Locked up! Somebody slip me a Get Out of Jail card!',
  ],
  accountant: [
    'In Jail. Honestly, zero rent liability for a few turns is not terrible.',
    'Temporary detention. On the bright side, my cash outflow just dropped to zero.',
    'Evaluating bail cost versus board rent risk from behind bars.',
  ],
  showboat: [
    'They put the star of the show in Jail?! Outrageous!',
    'Even behind bars, I still look like a tycoon!',
    'This cell is way too small for my ego—I am getting out ASAP!',
  ],
  underdog: [
    'Of course I land in Jail! At least the rent is free in here.',
    'Free room and board in Jail? Honestly, might save my bank account.',
    'Eish, behind bars again! Send snacks, please.',
  ],
};

const JAIL_RIVAL_LINES: VoiceBank = {
  shark: [
    'Stay cozy in there, {player}. We will divide up the board while you wait.',
    'Exactly where you belong, {player}!',
  ],
  diplomat: [
    'Take a breather in there, {player}—we will keep the table warm.',
    'Unlucky break, {player}! Hope you roll doubles soon.',
  ],
  gambler: [
    'Haha! Enjoy the timeout, {player}!',
    'Caught by the siren, {player}! Better luck next roll!',
  ],
  accountant: [
    'One fewer competitor buying deeds this round. Good for margins.',
    'Enjoy the zero-rent shelter, {player}.',
  ],
  showboat: [
    'Wave to the cameras from behind bars, {player}!',
    'Busted! That clears the stage for me, {player}!',
  ],
  underdog: [
    'Better you than me, {player}! Sorry not sorry!',
    'Hey, at least you cannot pay rent from in there, {player}!',
  ],
};

const AUCTION_BID_LINES: VoiceBank = {
  shark: [
    '{amount} for {space}. Come on, try to outbid me.',
    'Raising to {amount}. Back off, {space} is mine.',
    '{amount}! Do not waste my time if you cannot pay.',
  ],
  diplomat: [
    'I will offer {amount} for {space}—seems fair to me.',
    'Putting {amount} on the table for {space}.',
    'Let us make it {amount} for {space}.',
  ],
  gambler: [
    '{amount}! Let us push this auction to the moon!',
    'Bump it to {amount}! I love a good bidding war!',
    '{amount} for {space}—who wants to blink first?!',
  ],
  accountant: [
    'Bidding {amount}. Still within fair valuation for {space}.',
    '{amount} is acceptable for {space}.',
    'Countering at {amount}—disciplined ceiling.',
  ],
  showboat: [
    '{amount}! Step aside, big spender coming through!',
    'Make it {amount} for {space}! Watch how it is done!',
    'I see your bid and raise you to {amount}!',
  ],
  underdog: [
    'Throwing in {amount} for {space}—let me grab a bargain!',
    '{amount}! Come on, let the little guy have {space}!',
    'Staying in at {amount}!',
  ],
};

const AUCTION_WIN_LINES: VoiceBank = {
  shark: [
    'Sold! {space} for {amount}—what a steal.',
    'Outbid everyone and took {space}. Too easy.',
  ],
  diplomat: [
    'Happy to close {space} at {amount}. Good bidding, everyone.',
    'Thank you kindly—{space} for {amount} is a fair result.',
  ],
  gambler: [
    'YES! Won {space} at {amount}! Bidding war champion!',
    'Gavel down! {space} is mine for {amount}!',
  ],
  accountant: [
    'Secured {space} at {amount}. Solid acquisition price.',
    'Auction closed efficiently—{space} booked at {amount}.',
  ],
  showboat: [
    'Going once, going twice, SOLD to the champ for {amount}!',
    '{space} is mine! Nobody outbids me at this table!',
  ],
  underdog: [
    'Wait, I actually won {space} for {amount}?! Bargain of the match!',
    'Sneaky win on {space} at {amount}! I will take it!',
  ],
};

const TRADE_LINES: VoiceBank = {
  shark: [
    'Pleasure doing business, {rival}. Pretty sure I got the better half of that deal.',
    'Deal closed with {rival}. Watch how fast this turns into a monopoly.',
    'Smart move cutting a deal with me, {rival}—now let us squeeze the rest of the board.',
  ],
  diplomat: [
    'A true win-win trade with {rival}! That is how you play the table.',
    'Handshakes all around—pleasure negotiating with you, {rival}!',
    'Mutually profitable swap with {rival}. This table just got serious.',
  ],
  gambler: [
    'Shook hands with {rival}! Let us see who won that trade in five turns!',
    'Big swap with {rival}! Love shaking up the board!',
    'High-stakes deal done with {rival}—time to rush houses and watch the fireworks!',
  ],
  accountant: [
    'Trade with {rival} settled. Both balance sheets look stronger.',
    'Executed value-positive swap with {rival}. Expected rent yield just jumped.',
    'Clean EV upgrade with {rival}—capital is already earmarked for houses.',
  ],
  showboat: [
    'Blockbuster deal with {rival}! Headlines across all ten provinces!',
    'That is how tycoons make moves—cheers, {rival}!',
    'Hope the rest of the table was watching—{rival} and I just flipped the board!',
  ],
  underdog: [
    'Pulled off a trade with {rival}! Maybe I do have a shot after all!',
    'Big handshake with {rival}—fingers crossed this sparks a comeback!',
    'Had to make a move with {rival} before the leader runs away with the match!',
  ],
};

const TRADE_PROPOSE_LINES: VoiceBank = {
  shark: [
    'Hey {rival}, take a look at this offer. Best deal you are getting today.',
    '{rival}, let us make a plan—check out my trade offer.',
  ],
  diplomat: [
    'Sent a friendly swap proposal your way, {rival}—let me know what you think!',
    '{rival}, I think we can both benefit here. Take a look at this deal.',
  ],
  gambler: [
    'Feeling bold, {rival}? Check out the trade I just slid across the table!',
    'Come on {rival}, let us shake up this match with a swap!',
  ],
  accountant: [
    '{rival}, I drafted a mutually efficient trade proposal for your review.',
    'Numbers line up nicely on this swap, {rival}. Have a look.',
  ],
  showboat: [
    '{rival}, I am offering you the deal of the century—sign on the dotted line!',
    'Check the table, {rival}! Let us make a headline trade!',
  ],
  underdog: [
    'Hey {rival}, help a scrappy player out? Sent you a fair trade offer!',
    'Worth a shot—check out my swap idea, {rival}!',
  ],
};

const DOUBLES_LINES: VoiceBank = {
  shark: [
    'Doubles ({dice})! Momentum is all mine.',
    'Rolling doubles ({dice})—keep the pressure on!',
  ],
  diplomat: [
    'Nice doubles ({dice})! I get another go.',
    'Lucky doubles ({dice})—let us see where the next roll takes me.',
  ],
  gambler: [
    'DOUBLES ({dice})! The dice are on fire tonight!',
    'Hot hands! Doubles ({dice})—roll again!',
  ],
  accountant: [
    'Doubles ({dice}). Extra turn increases board velocity.',
    'Rolled {dice}—one-in-six odds paying off.',
  ],
  showboat: [
    'BAM! Doubles ({dice})! Give me those dice right back!',
    'Back-to-back spotlight—doubles ({dice})!',
  ],
  underdog: [
    'Yes! Doubles ({dice})! Finally catching a break!',
    'Whoa, doubles ({dice})—watch me zoom around this board!',
  ],
};

const ROUTINE_ROLL_LINES: VoiceBank = {
  shark: [
    'Rolled {dice} to {space}. Keeping my eyes on the prize.',
    '{dice} lands me at {space}. Still hunting for monopolies.',
    'Cruising through {space} on a {dice}. Who is next?',
  ],
  diplomat: [
    'Rolled {dice}—just passing through {space}.',
    'Nice easy {dice} onto {space}. How is everyone feeling?',
    'Visiting {space} on a {dice}. Always good to check the neighborhood.',
  ],
  gambler: [
    'Rolled a {dice} to {space}—wanted a bigger swing, next turn!',
    '{dice} puts me on {space}. Keeping the pace fast!',
    'Safe landing on {space} after a {dice}. Living on the edge!',
  ],
  accountant: [
    'Rolled {dice} to {space}. Zero rent owed—optimal outcome.',
    'Clean turn on {space} ({dice}). Preserving liquidity.',
    '{dice} onto {space}. Cash reserves remain intact.',
  ],
  showboat: [
    'Strutting onto {space} with a clean {dice}!',
    'Rolled {dice} right into {space}—watch this space!',
    'Just making a quick cameo at {space} on a {dice}!',
  ],
  underdog: [
    'Phew! {dice} landed me safely on {space}. Dodged the rent!',
    'Safe on {space} with a {dice}! I will take every quiet turn I can get.',
    'Rolled {dice} to {space}—wallet survived another round!',
  ],
};

const JACKPOT_OR_GO_LINES: VoiceBank = {
  shark: [
    'Collected {amount}! More ammo for the next auction.',
    'Fresh {amount} in the bank—time to put it to work.',
  ],
  diplomat: [
    'Lovely {amount} boost! Just what the budget needed.',
    'Always nice picking up {amount} on the way round.',
  ],
  gambler: [
    'BOOM! {amount} straight to the stack! Let it ride!',
    'Sweet {amount} payday! Now we are talking!',
  ],
  accountant: [
    '{amount} inflow recorded. Liquidity ratio improved.',
    'Collected {amount}. Reinvesting into core holdings.',
  ],
  showboat: [
    'Make it rain! {amount} straight into the VIP vault!',
    '{amount} payday! Looking richer every single lap!',
  ],
  underdog: [
    'YES! {amount}?! That just saved my whole game!',
    'Needed that {amount} so badly—back in business!',
  ],
};

const TAX_OR_CARD_PAY_LINES: VoiceBank = {
  shark: [
    '{amount} out the window? Annoying, barely a scratch though.',
    'Paid {amount}. I will make double that back on rent.',
  ],
  diplomat: [
    'Paid my {amount} dues—good civic duty, I suppose!',
    'Eish, {amount} gone to the pot. Somebody is going to enjoy Free Parking.',
  ],
  gambler: [
    'Ouch! Lost {amount} right there—easy come, easy go!',
    '{amount}?! That card/tax is out to get me!',
  ],
  accountant: [
    'Unplanned {amount} expense. Adjusting reserve targets.',
    'Paid {amount}. Always budget for unexpected liabilities.',
  ],
  showboat: [
    '{amount}?! Consider it a luxury tax for being this fabulous.',
    'Paid {amount} without even flinching—well, maybe a little.',
  ],
  underdog: [
    'Eish, {amount}?! Give my wallet a break!',
    'Every time I save up, a {amount} bill shows up!',
  ],
};

const MORTGAGE_LINES: VoiceBank = {
  shark: [
    'Mortgaging {space} temporarily—strategic cash move, do not get excited.',
    'Freeing up cash on {space}. Just loading up for a bigger play.',
  ],
  diplomat: [
    'Mortgaging {space} for now to keep things balanced.',
    'Tight squeeze—putting {space} on mortgage until the next payday.',
  ],
  gambler: [
    'Mortgaged {space} to stay in the action! Never fold!',
    'Raising quick Kwacha off {space}—comeback starts now!',
  ],
  accountant: [
    'Restructuring debt: mortgaged {space} to maintain solvency.',
    'Liquidating equity in {space} to protect core monopolies.',
  ],
  showboat: [
    'Just a temporary cash-flow pause on {space}—the show goes on!',
    'Mortgaging {space}? Merely a plot twist before my grand finale!',
  ],
  underdog: [
    'Had to mortgage {space}... hanging in there by a thread!',
    'Sorry {space}, I will buy you back as soon as I pass GO!',
  ],
};

const BANKRUPT_LINES: VoiceBank = {
  shark: [
    'Out?! No way... enjoy the crown, {rival}, I want a rematch.',
    'Bankrupt. Fine—you got me this time, table.',
  ],
  diplomat: [
    'Well played everyone! I am officially out of Kwacha—good luck to the survivors.',
    'That is curtains for me. Fantastic match, everyone!',
  ],
  gambler: [
    'Busted out! Went down swinging though—zero regrets!',
    'All-in and all-out! What a wild ride, good luck folks!',
  ],
  accountant: [
    'Liabilities exceeded assets. Officially filing for bankruptcy. Good game.',
    'The numbers finally caught up with me. Well played, {rival}.',
  ],
  showboat: [
    'Wait—the star cannot leave the stage early! GG everyone, take a bow!',
    'Bankrupt?! Tell the press I retired undefeated in spirit!',
  ],
  underdog: [
    'And the underdog finally runs out of Kwacha! Almost pulled it off too!',
    'I fought to the very last Kwacha! Good game, everyone!',
  ],
};

const WIN_LINES: VoiceBank = {
  shark: [
    'Checkmate! Every province, every Kwacha—mine. Who wants a rematch?',
    'Total domination. Told you all I was not playing nice!',
  ],
  diplomat: [
    'What a match! Thank you everyone for a brilliant game across Zambia.',
    'Victory! Great trades and great company—shall we run it back?',
  ],
  gambler: [
    'WOOHOO!! High risk, highest reward—the table is MINE!',
    'Called it from turn one! The dice delivered the championship!',
  ],
  accountant: [
    'Match concluded. Disciplined capital allocation wins again.',
    'Balance sheet victorious. Thank you for a statistically fascinating match.',
  ],
  showboat: [
    'CHAMPION OF ZAMBIA MONOPOLY! Bring out the trophy and the drums!',
    'Put my statue in the center of the board—what a performance!',
  ],
  underdog: [
    'NO WAY!! The underdog actually won the whole table!!',
    'From scraping by to owning the whole country—never count me out!',
  ],
};

const WIN_RUNNERUP_LINES: VoiceBank = {
  shark: ['Rematch. Right now, {player}.', 'Alright {player}, you earned that one—barely.'],
  diplomat: ['Congratulations, {player}! Well-deserved win.', 'Bravo, {player}! Brilliant match.'],
  gambler: ['GG {player}! Next game my dice are taking the crown!', 'What a finish, {player}!'],
  accountant: ['Well executed, {player}. Your strategy was sound.', 'Congrats, {player}. Solid ROI.'],
  showboat: ['Take a bow, {player}—you stole my spotlight fair and square!', 'GG {player}, great show!'],
  underdog: ['GG {player}! That was way too fun!', 'Congrats {player}—I will get you next time!'],
};

/* ============================================================================
 * EVENT TRANSITION CHAT GENERATOR (High-energy, contextual, anti-repeat)
 * ============================================================================ */

export function generateBotChatterForTransition(
  prev: GameState | null,
  next: GameState,
  recentTexts: string[],
): ChatMessage[] {
  const bots = getActiveBots(next);
  if (bots.length === 0 && next.phase !== 'GAME_OVER') return [];

  const usedTexts = [...recentTexts];
  const out: ChatMessage[] = [];
  const pushBot = (bot: Player, bank: VoiceBank, vars: LineVars = {}) => {
    const p = getBotPersonality(bot);
    const text = pickLine(bank[p], { player: bot.name, ...vars }, usedTexts);
    usedTexts.push(text);
    out.push(makeBotMsg(bot, text));
  };

  // 1. Fresh match start greeting (2 bots set the mood!)
  if (!prev) {
    const shuffled = [...bots].sort(() => Math.random() - 0.5);
    if (shuffled[0]) pushBot(shuffled[0], GAME_START_LINES);
    if (shuffled[1]) pushBot(shuffled[1], GAME_START_LINES);
    return out;
  }

  // 2. Game Over
  if (prev.phase !== 'GAME_OVER' && next.phase === 'GAME_OVER') {
    const winner = next.players.find((p) => p.id === next.winnerId);
    if (winner?.isBot) {
      pushBot(winner, WIN_LINES);
    }
    const otherBots = next.players.filter((p) => p.isBot && p.id !== winner?.id);
    const responder = pickRandom(otherBots);
    if (responder) {
      pushBot(responder, WIN_RUNNERUP_LINES, { player: winner?.name ?? 'champ' });
    }
    return out;
  }

  // 3. Newly bankrupt player
  const newlyBankrupt = next.players.find(
    (p) => p.bankrupt && !prev.players.find((op) => op.id === p.id)?.bankrupt,
  );
  if (newlyBankrupt) {
    const creditor = prev.pendingDebt?.creditorId
      ? next.players.find((p) => p.id === prev.pendingDebt!.creditorId)
      : undefined;
    if (newlyBankrupt.isBot) {
      pushBot(newlyBankrupt, BANKRUPT_LINES, { rival: creditor?.name ?? 'everyone' });
    }
    const rival =
      (creditor?.isBot && !creditor.bankrupt ? creditor : null) ??
      pickRandom(getActiveBots(next, [newlyBankrupt.id]));
    if (rival) {
      pushBot(rival, WIN_RUNNERUP_LINES, { player: newlyBankrupt.name });
    }
    return out;
  }

  // 4. Trade executed
  if (
    next.lastEvent?.type === 'trade' &&
    next.lastEvent.seq !== prev.lastEvent?.seq
  ) {
    const fromP = next.players.find((p) => p.id === next.lastNotice?.fromPlayerId);
    const toP = next.players.find((p) => p.id === next.lastNotice?.toPlayerId);
    if (fromP?.isBot && !fromP.bankrupt) {
      pushBot(fromP, TRADE_LINES, { rival: toP?.name ?? 'my partner' });
    }
    if (toP?.isBot && !toP.bankrupt) {
      pushBot(toP, TRADE_LINES, { rival: fromP?.name ?? 'my partner' });
    }
    if (out.length === 0) {
      const bystander = pickRandom(bots);
      if (bystander) {
        pushBot(bystander, TRADE_LINES, { rival: fromP?.name ?? 'the table' });
      }
    }
    return out;
  }

  // 5. Proactive bot trade proposed to human
  if (!prev.pendingTrade && next.pendingTrade) {
    const proposer = next.players.find((p) => p.id === next.pendingTrade!.fromPlayerId);
    const target = next.players.find((p) => p.id === next.pendingTrade!.toPlayerId);
    if (proposer?.isBot && !proposer.bankrupt) {
      pushBot(proposer, TRADE_PROPOSE_LINES, { rival: target?.name ?? 'friend' });
      return out;
    }
  }

  // 6. Rent payment (notice seq changed & kind === 'rent')
  if (
    next.lastNotice?.kind === 'rent' &&
    next.lastNotice.seq !== prev.lastNotice?.seq
  ) {
    const tenant = next.players.find((p) => p.id === next.lastNotice!.fromPlayerId);
    const landlord = next.players.find((p) => p.id === next.lastNotice!.toPlayerId);
    const amount = formatKwacha(next.lastNotice.amount ?? 0);
    const spaceName = next.lastNotice.subtitle ?? 'that property';

    if (landlord?.isBot && !landlord.bankrupt) {
      pushBot(landlord, RENT_LANDLORD_LINES, {
        rival: tenant?.name ?? 'friend',
        amount,
        space: spaceName,
      });
    }
    if (tenant?.isBot && !tenant.bankrupt) {
      pushBot(tenant, RENT_VICTIM_LINES, {
        rival: landlord?.name ?? 'the landlord',
        amount,
        space: spaceName,
      });
    }
    if (out.length > 0) return out;
  }

  // 7. Property bought (normal buy OR auction win)
  const auctionJustEnded = prev.phase === 'AUCTION' && next.phase !== 'AUCTION' && prev.auction;
  if (auctionJustEnded && prev.auction) {
    const sp = ZAMBIA_BOARD[prev.auction.spaceId];
    const ownerId = next.properties[sp.id]?.ownerId;
    const winner = ownerId ? next.players.find((p) => p.id === ownerId) : undefined;
    if (winner?.isBot && !winner.bankrupt) {
      const completedSet =
        sp.colorGroup && hasFullColorSet(next, winner.id, sp.colorGroup);
      if (completedSet) {
        pushBot(winner, MONOPOLY_LINES, { group: groupLabel(sp.colorGroup), space: sp.shortName });
        const rival = pickRandom(getActiveBots(next, [winner.id]));
        if (rival) {
          pushBot(rival, MONOPOLY_RIVAL_LINES, {
            player: winner.name,
            group: groupLabel(sp.colorGroup),
          });
        }
      } else {
        pushBot(winner, AUCTION_WIN_LINES, {
          space: sp.shortName,
          amount: formatKwacha(prev.auction.highestBid),
        });
      }
      return out;
    }
  }

  if (
    next.lastEvent?.type === 'buy' &&
    next.lastEvent.seq !== prev.lastEvent?.seq
  ) {
    const buyer =
      next.players.find((p) => p.id === next.lastNotice?.fromPlayerId) ??
      next.players[next.currentPlayerIndex];
    const boughtSpace = ZAMBIA_BOARD.find(
      (sp) =>
        next.properties[sp.id]?.ownerId === buyer?.id &&
        prev.properties[sp.id]?.ownerId !== buyer?.id,
    );
    if (buyer && boughtSpace) {
      const completedSet =
        boughtSpace.colorGroup && hasFullColorSet(next, buyer.id, boughtSpace.colorGroup);
      if (completedSet) {
        if (buyer.isBot) {
          pushBot(buyer, MONOPOLY_LINES, {
            group: groupLabel(boughtSpace.colorGroup),
            space: boughtSpace.shortName,
          });
        }
        const rival = pickRandom(getActiveBots(next, [buyer.id]));
        if (rival) {
          pushBot(rival, MONOPOLY_RIVAL_LINES, {
            player: buyer.name,
            group: groupLabel(boughtSpace.colorGroup),
          });
        }
        return out;
      }

      if (buyer.isBot) {
        pushBot(buyer, BUY_LINES, {
          space: boughtSpace.shortName,
          amount: formatKwacha(boughtSpace.price ?? 0),
        });
        return out;
      }
    }
  }

  // 8. Auction bid placed
  if (
    prev.phase === 'AUCTION' &&
    next.phase === 'AUCTION' &&
    prev.auction &&
    next.auction &&
    next.auction.highestBid > prev.auction.highestBid &&
    next.auction.highestBidderId
  ) {
    const bidder = next.players.find((p) => p.id === next.auction!.highestBidderId);
    const sp = ZAMBIA_BOARD[next.auction.spaceId];
    if (bidder?.isBot && Math.random() < 0.65) {
      pushBot(bidder, AUCTION_BID_LINES, {
        space: sp.shortName,
        amount: formatKwacha(next.auction.highestBid),
      });
      return out;
    }
  }

  // 9. House / Hotel built
  if (
    next.lastEvent?.type === 'build' &&
    next.lastEvent.seq !== prev.lastEvent?.seq
  ) {
    const builtSpace = ZAMBIA_BOARD.find(
      (sp) => (next.properties[sp.id]?.houses ?? 0) > (prev.properties[sp.id]?.houses ?? 0),
    );
    const builder = builtSpace
      ? next.players.find((p) => p.id === next.properties[builtSpace.id]?.ownerId)
      : undefined;
    if (builtSpace && builder) {
      const houses = next.properties[builtSpace.id]?.houses ?? 1;
      const unit = houses >= 5 ? 'hotel' : 'house';
      if (builder.isBot) {
        pushBot(builder, BUILD_LINES, { space: builtSpace.shortName, unit });
      }
      if (houses >= 3 || Math.random() < 0.55) {
        const rival = pickRandom(getActiveBots(next, [builder.id]));
        if (rival) {
          pushBot(rival, BUILD_RIVAL_LINES, {
            player: builder.name,
            space: builtSpace.shortName,
            unit,
          });
        }
      }
      return out;
    }
  }

  // 10. Sent to Jail
  const newlyJailed = next.players.find(
    (p) => p.inJail && !prev.players.find((op) => op.id === p.id)?.inJail,
  );
  if (newlyJailed) {
    if (newlyJailed.isBot) {
      pushBot(newlyJailed, JAIL_LINES);
    }
    const rival = pickRandom(getActiveBots(next, [newlyJailed.id]));
    if (rival) {
      pushBot(rival, JAIL_RIVAL_LINES, { player: newlyJailed.name });
    }
    return out;
  }

  // 11. Earned (Free Parking jackpot, card bonus, GO) or Paid (tax, card fee)
  if (
    next.lastNotice &&
    next.lastNotice.seq !== prev.lastNotice?.seq &&
    (next.lastNotice.kind === 'earned' || next.lastNotice.kind === 'paid')
  ) {
    const actor = next.players.find(
      (p) => p.id === (next.lastNotice!.fromPlayerId ?? next.lastNotice!.toPlayerId),
    ) ?? next.players[next.currentPlayerIndex];
    if (actor?.isBot && !actor.bankrupt) {
      const amount = formatKwacha(next.lastNotice.amount ?? 0);
      if (next.lastNotice.kind === 'earned') {
        pushBot(actor, JACKPOT_OR_GO_LINES, { amount });
      } else {
        pushBot(actor, TAX_OR_CARD_PAY_LINES, { amount });
      }
      return out;
    }
  }

  // 12. Mortgage
  const newlyMortgaged = ZAMBIA_BOARD.find(
    (sp) => next.properties[sp.id]?.mortgaged && !prev.properties[sp.id]?.mortgaged,
  );
  if (newlyMortgaged) {
    const owner = next.players.find((p) => p.id === next.properties[newlyMortgaged.id]?.ownerId);
    if (owner?.isBot && !owner.bankrupt && Math.random() < 0.7) {
      pushBot(owner, MORTGAGE_LINES, { space: newlyMortgaged.shortName });
      return out;
    }
  }

  // 13. Roll / Doubles (keeps almost every turn lively!)
  if (
    next.lastEvent?.type === 'roll' &&
    next.lastEvent.seq !== prev.lastEvent?.seq
  ) {
    const roller = next.players[next.currentPlayerIndex];
    if (roller?.isBot && !roller.bankrupt) {
      const [d1, d2] = next.lastDice;
      const diceStr = `${d1}+${d2}`;
      const landed = ZAMBIA_BOARD[roller.position];

      if (next.rolledDoubles) {
        pushBot(roller, DOUBLES_LINES, { dice: diceStr, space: landed.shortName });
        return out;
      }

      // If they didn't land on an unowned property (which will immediately trigger a buy/auction chat),
      // drop a lively turn comment on most rolls!
      const willTriggerBuyOrAuction = next.phase === 'BUY_OR_AUCTION';
      if (!willTriggerBuyOrAuction && Math.random() < 0.78) {
        pushBot(roller, ROUTINE_ROLL_LINES, { dice: diceStr, space: landed.shortName });
        return out;
      }
    }
  }

  return out;
}

/* ============================================================================
 * INTERACTIVE REPLIES TO USER / SPECTATOR CHAT
 * ============================================================================ */

type UserIntent =
  | 'reaction_good_roll'
  | 'reaction_nice_trade'
  | 'reaction_ouch'
  | 'reaction_no_mercy'
  | 'greeting'
  | 'trash_talk'
  | 'trade'
  | 'money'
  | 'jail'
  | 'cheer'
  | 'general';

function classifyUserMessage(text: string, isReaction: boolean): UserIntent {
  const lower = text.trim().toLowerCase();
  if (isReaction) {
    if (lower.includes('roll')) return 'reaction_good_roll';
    if (lower.includes('trade')) return 'reaction_nice_trade';
    if (lower.includes('ouch')) return 'reaction_ouch';
    if (lower.includes('mercy')) return 'reaction_no_mercy';
  }
  if (/\b(hi|hello|hey|yo|sup|howdy|muli|bwanji|morning|evening)\b/.test(lower)) {
    return 'greeting';
  }
  if (/\b(trade|deal|swap|sell|offer|negotiate)\b/.test(lower)) {
    return 'trade';
  }
  if (/\b(jail|prison|bail|busted|locked|cell)\b/.test(lower)) {
    return 'jail';
  }
  if (/\b(rent|cash|kwacha|money|rich|broke|bankrupt|hotel|house|tax)\b/.test(lower)) {
    return 'money';
  }
  if (/\b(lose|losing|beat|crush|easy|noob|rigged|scam|trash|luck|lucky|no mercy|destroy|win)\b/.test(lower)) {
    return 'trash_talk';
  }
  if (/\b(nice|good|gg|wow|haha|lol|lmao|lets go|let's go|cheer|love|amazing|fire|sharp)\b/.test(lower)) {
    return 'cheer';
  }
  return 'general';
}

const USER_REPLY_BANKS: Record<UserIntent, VoiceBank> = {
  reaction_good_roll: {
    shark: ['Skill, not luck, {user}. Watch the next one.', 'Pure precision on those dice!'],
    diplomat: ['Appreciate that, {user}! The dice are being kind.', 'Cheers, {user}—good vibes at the table!'],
    gambler: ['Told you my hands were hot, {user}!', 'That is what we like to see! Keep them rolling!'],
    accountant: ['Statistically favorable roll, {user}.', 'Thank you, {user}. Right on target.'],
    showboat: ['Did you see that spin, {user}?! Championship form!', 'Thank you, thank you—autographs after the match!'],
    underdog: ['Finally some luck going my way, {user}!', 'Cheers {user}! I needed that roll badly!'],
  },
  reaction_nice_trade: {
    shark: ['Wait until you see what I build with it, {user}.', 'Always looking for the edge, {user}.'],
    diplomat: ['Fair deals make the best games, {user}!', 'Thank you, {user}—glad you liked that swap!'],
    gambler: ['Gotta shake up the board somehow, {user}!', 'High-stakes trading—that is how we play!'],
    accountant: ['Mutual value creation, {user}. Clean deal.', 'Efficient exchange on both sides.'],
    showboat: ['Art of the deal right there, {user}!', 'Big moves only on this table!'],
    underdog: ['Hey, if it keeps me alive, I am taking it, {user}!', 'Hope that swap pays off!'],
  },
  reaction_ouch: {
    shark: ['No sympathy on this board, {user}!', 'That is Monopoly—pay up and keep moving!'],
    diplomat: ['Yeah, that one stung a little, {user}.', 'Rough landing—everybody takes a hit eventually!'],
    gambler: ['Eish, felt that one from across the table, {user}!', 'Big swings, big pain—part of the thrill!'],
    accountant: ['Significant variance on that turn, {user}.', 'That is why you always keep a cash reserve.'],
    showboat: ['Drama! Chaos! This table has it all, {user}!', 'Ooh, that rent hit left a mark!'],
    underdog: ['Right?! My heart skipped a beat too, {user}!', 'Eish, glad it was not my wallet this time!'],
  },
  reaction_no_mercy: {
    shark: ['Now you are speaking my language, {user}!', 'Zero mercy—only one tycoon walks away!'],
    diplomat: ['Haha, keeping it competitive, {user}! I respect it.', 'Alright, gloves off then—politely!'],
    gambler: ['All gas, no brakes, {user}! Let us go!', 'That is the energy I want on this table!'],
    accountant: ['Ruthless optimization noted, {user}.', 'No sentimentality in business. Agreed.'],
    showboat: ['YES! Crank up the heat, {user}! No mercy!', 'You heard {user}—time to bring out the hotels!'],
    underdog: ['Whoa, take it easy on me, {user}!', 'No mercy?! Guess I better start playing mean too!'],
  },
  greeting: {
    shark: ['Hey {user}. Hope you are ready to watch a masterclass.', 'Welcome to the table, {user}—keep your Kwacha close.'],
    diplomat: ['Hey {user}! Great to have you at the table.', 'Muli bwanji, {user}! Ready for a great match?'],
    gambler: ['Yo {user}! Pull up a chair, the dice are red hot!', 'Hey {user}! Pick your favorite to win!'],
    accountant: ['Hello {user}. All accounts are balanced and ready.', 'Greetings, {user}. Enjoy the match.'],
    showboat: ['Welcome to the show, {user}! Front-row seats!', 'Hey {user}! Watch me take over all ten provinces!'],
    underdog: ['Hey {user}! Cheer for the underdog, please!', 'Hi {user}! Trying my best not to go broke out here!'],
  },
  trash_talk: {
    shark: ['Big talk, {user}! Let the Kwacha do the talking.', 'Careful, {user}—I remember everything when it is trade time.'],
    diplomat: ['Haha, bold words, {user}! We will see how the board plays out.', 'Loving the banter, {user}—may the best player win!'],
    gambler: ['Oh, you want to bet on that, {user}?! Watch this next roll!', 'Talk is cheap, {user}—the dice decide everything!'],
    accountant: ['Confidence is not a line item on the balance sheet, {user}.', 'We shall let the final net worth decide, {user}.'],
    showboat: ['Ooh, {user} is bringing the spice! I love it!', 'Keep talking, {user}—it just makes my victory speech sweeter!'],
    underdog: ['Hey, keep underestimating us, {user}—that is how upsets happen!', 'Easy now, {user}, the match is not over yet!'],
  },
  trade: {
    shark: ['Want a deal, {user}? Better bring a monopoly piece or serious Kwacha.', 'I only trade if I come out ahead, {user}.'],
    diplomat: ['Always happy to talk trades, {user}! Send over a fair swap anytime.', 'A good trade can flip the whole board, {user}.'],
    gambler: ['Swap deeds? Now you have my attention, {user}!', 'Let us wheel and deal! Who is feeling brave?'],
    accountant: ['Every deed has a fair price, {user}. Show me the numbers.', 'I evaluate all proposals strictly on ROI, {user}.'],
    showboat: ['Let us make a blockbuster trade, {user}! Wake up the table!', 'Big trades only—none of this small-change stuff!'],
    underdog: ['I am open to almost any fair swap right now, {user}!', 'Make me a good offer and we have a deal!'],
  },
  money: {
    shark: ['Kwacha rules everything around this board, {user}.', 'Stay liquid or get bought out—simple as that.'],
    diplomat: ['It is all about pacing your Kwacha across the provinces, {user}.', 'Rent climbs fast once those houses go up!'],
    gambler: ['You cannot win big if you are scared to spend, {user}!', 'Cash is meant to be risked on deeds and hotels!'],
    accountant: ['Liquidity and rent yield—that is the whole game, {user}.', 'Never drop below your emergency reserve, {user}.'],
    showboat: ['Watch those Kwacha stacks grow, {user}!', 'If you are not building hotels, are you even playing?!'],
    underdog: ['Every time I look at my Kwacha balance I get nervous, {user}!', 'Just trying to survive until the next GO salary!'],
  },
  jail: {
    shark: ['Jail is just a pit stop—my properties still collect rent!', 'Lock them up, more unowned towns for me!'],
    diplomat: ['Nobody likes hearing that siren, {user}.', 'Early game Jail hurts, late game it is practically a vacation!'],
    gambler: ['Hate sitting in Jail—I need to be rolling!', 'Pay bail and get back in the fight, I say!'],
    accountant: ['In the late game, Jail is the safest real estate on the board, {user}.', 'Zero rent risk behind bars. Smart players know when to stay.'],
    showboat: ['Even the police cruiser makes an entrance on this board, {user}!', 'Too much star power for one cell!'],
    underdog: ['Honestly, free shelter in Jail is not the worst deal, {user}!', 'Keep that siren away from me!'],
  },
  cheer: {
    shark: ['Appreciate the energy, {user}—now watch me close this out.', 'Sharp eye, {user}!'],
    diplomat: ['Love the vibe at this table, {user}!', 'Right back at you, {user}—great game so far!'],
    gambler: ['YES! Keep that hype coming, {user}!', 'This match is electric, {user}!'],
    accountant: ['Glad you are enjoying the match, {user}.', 'Sharp observation, {user}.'],
    showboat: ['Give it up for {user}, best energy at the table!', 'You know it, {user}! Pure entertainment!'],
    underdog: ['Thanks for the hype, {user}! Needed that boost!', 'Haha, loving this match, {user}!'],
  },
  general: {
    shark: ['Stay sharp, {user}—this board turns brutal fast.', 'Eyes on the table, {user}. Big moves coming.'],
    diplomat: ['Hear you, {user}! This is shaping up to be a classic match.', 'Good call, {user}—let us see what the next lap brings.'],
    gambler: ['Anything can happen on the next roll, {user}!', 'Stick around, {user}—things are about to get wild!'],
    accountant: ['Noted, {user}. Let us see how the next few turns play out.', 'Interesting point, {user}. Watching the board closely.'],
    showboat: ['You heard {user}! Time to put on a real show!', 'Oh, this match is just getting started, {user}!'],
    underdog: ['Facts, {user}! Just hoping my dice cooperate!', 'Right there with you, {user}—wild game so far!'],
  },
};

export function generateBotRepliesToUser(
  state: GameState,
  senderName: string,
  userText: string,
  isReaction: boolean,
  recentTexts: string[],
): ChatMessage[] {
  const activeBots = getActiveBots(state);
  if (activeBots.length === 0) return [];

  const lower = userText.toLowerCase();
  const intent = classifyUserMessage(userText, isReaction);
  const usedTexts = [...recentTexts];
  const out: ChatMessage[] = [];

  // Prefer a bot directly mentioned by name, else active turn bot or random bot
  const mentioned = activeBots.find((b) => lower.includes(b.name.toLowerCase()));
  const current = state.players[state.currentPlayerIndex];
  const primary =
    mentioned ??
    (current?.isBot && !current.bankrupt && Math.random() < 0.55
      ? current
      : pickRandom(activeBots));

  if (!primary) return [];

  const primaryVoice = getBotPersonality(primary);
  const reply1 = pickLine(
    USER_REPLY_BANKS[intent][primaryVoice],
    { user: senderName, player: primary.name },
    usedTexts,
  );
  usedTexts.push(reply1);
  out.push(makeBotMsg(primary, reply1));

  // High-energy table: ~45% chance a second bot chimes in too!
  const others = activeBots.filter((b) => b.id !== primary.id);
  if (others.length > 0 && Math.random() < 0.45) {
    const secondary = pickRandom(others);
    if (secondary) {
      const secVoice = getBotPersonality(secondary);
      const reply2 = pickLine(
        USER_REPLY_BANKS[intent][secVoice],
        { user: senderName, player: secondary.name },
        usedTexts,
      );
      usedTexts.push(reply2);
      out.push(makeBotMsg(secondary, reply2));
    }
  }

  return out;
}

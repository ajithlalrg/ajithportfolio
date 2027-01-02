/**
 * Everything the robots of Port Uptime say. They live by uptime, queues, releases and deadlines, and they are dry,
 * warm and a little silly about it.
 *
 * Words in braces are filled in when a line is spoken: {kit} the hero, {name} and {job} the speaker, {district},
 * {city}, {rank}, {ticket} the last ticket shipped, {car}, {sp} an amount, and the game's own terms ({police},
 * {heat}, {charge}, {boost}, {failed}, {down}) so that no line spells one of them out by itself.
 */
import type { Rng } from "../types";
import type { Temper } from "./people";

export const GREET: Record<Temper, readonly string[]> = {
  sunny: [
    "Oh! A courier! Best job in {city}. Second best. I have the best one.",
    "Hello, hello! You look freshly charged.",
    "A new face! I like new faces. They have not heard my stories.",
    "Good evening! Or morning. I lost count around the third reboot.",
    "{kit}, is it? It says so on your pack. Lovely lettering.",
    "You stopped! Nobody stops. Everybody has a deadline.",
    "Hi there! Mind the shine, I was polished today.",
    "A visitor! Quick, everyone look busy. Oh. It's just me.",
  ],
  dry: [
    "Yes. I am a robot. So are you. Now that is out of the way.",
    "State your business. Or don't. I was only standing here.",
    "Ah. Small talk. I have eleven minutes budgeted for it this quarter.",
    "You have the look of someone with a delivery and no map.",
    "Hello. That was the greeting. There will be no second one.",
    "I was enjoying a silence. Go on, then.",
    "A courier. The last one owed me a signature.",
    "Welcome to my corner of the pavement. The rent is reasonable.",
  ],
  grumpy: [
    "What. I'm in a queue. The queue is me. It still counts.",
    "If this is a survey, I'm out of battery.",
    "Oh good. A fast one. You lot never look where you run.",
    "Mind the toes. They're new. Well, refurbished.",
    "You again? No? You all look alike with that pack on.",
    "I had a nice frown going, and now you've interrupted it.",
    "Whatever you're delivering, I didn't order it.",
    "Hmph. Talk, then. My patience has a short warranty.",
  ],
  shy: [
    "Oh! Um. Hello. Was I in the way? I can be elsewhere.",
    "Me? You want to talk to me? I haven't prepared anything.",
    "H-hello. Sorry, my volume knob sticks.",
    "Oh, a courier. I waved at one once. It was a lamp post.",
    "Hi. I was counting the paving stones. There are a lot.",
    "Is this a conversation? I've read about those.",
    "Oh dear. Eye contact. Well. Hello.",
    "You're {kit}! I mean. Hello, stranger I know nothing about.",
  ],
  keen: [
    "Courier! Courier! Is it true you get to run everywhere?!",
    "Whoa, is that a real delivery pack? Can I hear it zip?",
    "You're {kit}! The new one! I read the whole notice board!",
    "Hi! I'm {name}! I have forty questions! I'll start with one.",
    "Best. Night. Ever. Something is shipping, I can feel it in my fans.",
    "Ooh, you stopped for ME. Wait till I tell the toaster.",
    "Hey hey hey! Fast legs! Teach me the sprint thing!",
    "A real courier, up close! You're shorter than the posters.",
  ],
};

/** met before, but not yet a friend */
export const AGAIN = [
  "{kit}! Back again. I kept your spot on the pavement warm.",
  "Oh, it's you. I told everyone about you. Both of them.",
  "We meet again. I have updated my opinion of you. Slightly upward.",
  "Still running? Good. Someone has to.",
  "Ah, the courier who talks. Rare model.",
  "You came back! Nobody comes back. The pier robots said you wouldn't.",
  "{kit}. Yes. I remember. My memory was tidied up just for this.",
  "Twice in one night. People will say we're friends.",
  "Look who it is. The fastest feet in {district}.",
  "I was just thinking about you. Well. About parcels. Close enough.",
  "Welcome back. Nothing has changed. I checked.",
  "Oh good, a familiar pack. How is the night treating you?",
];
export const FRIEND = [
  "{kit}! My favourite courier. Don't tell the others.",
  "There's my friend! I saved you a joke.",
  "Friend {kit}! The street is better when you're on it.",
  "You! Come here. No, stay there. I'll wave. There. Waved.",
  "I put you on my list of good things. Right under fresh oil.",
  "{kit}, old pal. Old since this evening, but still.",
  "The hero of my errands returns!",
  "I told the whole of {district} you helped me. They want autographs.",
];

export const DISTRICT: Record<string, readonly string[]> = {
  oldtown: [
    "The Old Quarter has cobbles older than my firmware. Both still work.",
    "They say the clock here has never been wrong. It has also never been fast.",
    "Every alley in the Old Quarter leads somewhere. Usually to another alley.",
    "We don't rush in the Old Quarter. We arrive with dignity, a little late.",
    "My grandbot laid these stones. Unevenly. It's called character.",
    "Visitors ask where the old part is. I tell them: you're leaning on it.",
    "The lamps here hum an old tune. Nobody remembers setting it.",
    "Old Quarter rule: if it creaks, it's heritage.",
  ],
  downtown: [
    "Downtown never sleeps. It idles, at most, with the lights on.",
    "See those towers? Forty floors of meetings about the other forty floors.",
    "Everyone downtown walks fast and arrives at a queue.",
    "I once saw a lift go sideways here. Nobody looked up from their screens.",
    "Downtown's motto: on time is late, early is on time, and nobody is early.",
    "The glass up there is cleaned every night. The opinions, never.",
    "You can tell the hour downtown by which kettle is sighing.",
    "Busy, busy. Even the pigeons here carry badges.",
  ],
  techpark: [
    "Tech Park, where everything is a trial version. Including the benches.",
    "They tested a self-opening door here. It has been opening for six days.",
    "In Tech Park we don't say broken. We say 'still discovering what it does'.",
    "Half the robots here are prototypes. The other half are in denial.",
    "Careful, that bin has an update pending. It gets moody.",
    "The fountains run on a schedule nobody can find.",
    "Someone shipped a feature here at noon. They are still applauding.",
    "Tech Park has the fastest network and the slowest lunch queue.",
  ],
  heights: [
    "The Heights. Quiet streets, loud hedges. The gardeners compete.",
    "Up here the air is cleaner. We pay a fee. It's in the small print.",
    "My neighbour polishes his driveway. The driveway.",
    "You can see the whole city from the Heights. It looks less late from here.",
    "Nobody runs in the Heights. You'll be the talk of the hill.",
    "We have a committee for everything. There is a committee for committees.",
    "The Heights at night: crickets, sprinklers, and one robot practising the trumpet.",
    "Lovely up here. Even the speed bumps are tasteful.",
  ],
  docks: [
    "Docklands. Mind the cranes. They don't mind you.",
    "Every box on this dock is somebody's deadline.",
    "It smells of salt and hot metal here. We call it 'Tuesday'.",
    "A container went missing last week. It turned up full of rubber ducks. Nobody claimed it. Everybody wanted it.",
    "The night shift here never ends. We just rename it.",
    "Don't stand under a load, don't argue with a forklift. Dock wisdom.",
    "The big crane has a name. It won't tell us.",
    "Ships come in late and leave early. Like my cousin.",
  ],
  boardwalk: [
    "The Boardwalk! Where the sea air rusts you gently, like a hug.",
    "Have you tried the big wheel? Best view of your problems looking small.",
    "The arcade claw has never given up a prize. I respect its commitment.",
    "Sand gets in everything. I've been crunchy since spring.",
    "They sell battery floss on the pier. Pink, fizzy, terrible. Get two.",
    "The sea keeps perfect time. In, out, in, out. No overtime.",
    "On the Boardwalk every night is a Friday. Don't check the calendar.",
    "A gull stole my antenna cap once. Now it's a fashion.",
  ],
  circuit: [
    "Circuit Island. Where the speed limit is a suggestion box.",
    "Smell that? Warm rubber. They should bottle it.",
    "I've watched ten thousand laps here. Lap four thousand and six was the good one.",
    "The kerbs here are painted fresh every morning and ruined by lunch.",
    "Everybody on this island has a stopwatch and an opinion.",
    "Quiet night at the track. The tarmac is resting.",
    "They say the last corner is haunted. By understeer.",
    "If you hear an engine, step left. If you hear two, step faster.",
  ],
};

export const HOUR = {
  night: [
    "Release Night. You can hear the whole city holding its breath.",
    "Long night ahead. The good kind, with deadlines in it.",
    "Nobody in {city} sleeps on a Release Night. We pace. Professionally.",
    "The lamps are on and the queues are short. Best hour to get things done.",
    "The night shift pays in moonlight. I've asked about a raise.",
    "They ship before sunrise or not at all. No pressure, courier.",
    "Everything looks finished at night. That's why we release in the dark.",
    "On evenings like this, even the traffic lights feel hopeful.",
  ],
  small: [
    "It's the small hours. Even my clock is yawning.",
    "Still up? At this hour the only things awake are couriers and bugs.",
    "Three in the morning is when the good ideas and the bad ideas look alike.",
    "Shh. The street sweepers are dreaming.",
    "I'd be in standby, but somebody has to watch the pavement.",
    "The night is nearly spent. Spend the rest wisely.",
  ],
  dawn: [
    "Look at that sky. Sunrise. Somebody's deadline just got real.",
    "Morning already? I was halfway through a thought.",
    "First light. The city reboots, one window at a time.",
    "Dawn. The hour when the night owls and the early birds glare at each other.",
    "The sun is up. What isn't shipped now is a feature for next time.",
    "Fresh morning. Smells like warm circuits and second chances.",
  ],
  day: [
    "Daylight suits you. You can see where you're going, for once.",
    "Nice bright day. The solar types are insufferable about it.",
    "Day shift. Everything takes longer and everyone says hello.",
    "Sun's out. I've got my panels tilted like a sunflower.",
  ],
};

export const WEATHER: Record<string, readonly string[]> = {
  rain: [
    "Rain again. I'm waterproof to two metres and sulky to any depth.",
    "Mind the puddles. One of them is deeper than it admits.",
    "Good weather for rust and poetry.",
    "My umbrella routine failed. I'm calling this a shower.",
    "The roads go shiny in the rain. Pretty. Slippery. Mostly slippery.",
    "Drip, drip. That's my antenna. Ignore it.",
  ],
  fog: [
    "Fog's in. I've waved at three bollards so far.",
    "Can't see the towers tonight. They're still up there. Probably.",
    "Fog is just the sky coming down to read the street signs.",
    "Careful out there. In this fog everything is a surprise.",
    "I like fog. It gives the whole city soft edges.",
  ],
  storm: [
    "Storm night! Stay low, stay grounded. Especially grounded.",
    "That thunder rattled my bolts. All of them. I counted.",
    "Lightning, and a city of metal people. Who planned this?",
    "I'd go indoors, but the door is afraid too.",
    "Wild weather. Deliveries still due, I suppose. They always are.",
  ],
  clear: [
    "Clear skies. You can see every star and two satellites arguing.",
    "Perfect weather. I'm suspicious.",
    "Not a cloud. The forecast was right for once and won't stop mentioning it.",
    "Lovely and still. A good night for a run, if you're the running sort.",
  ],
};

/** What just happened, and what Kit looks like right now. */
export const NEWS = {
  heat: [
    "Those lights are for you, aren't they? {police} look cross.",
    "I'd keep moving. {police} have that look. The one with sirens.",
    "{heat} on a courier? What did you do, deliver too fast?",
    "If anyone asks, I never saw you. I'm very good at not seeing.",
    "There's a Hotfix Booth for that, you know. They don't ask questions. They ask for {spShort}.",
    "You're glowing on every scanner in {district}. Flattering, but still.",
  ],
  crash: [
    "I heard that from here. Was that you or the wall? Who won?",
    "That crunch! My fillings rattled. I don't even have fillings.",
    "There's a Patch Bay for dents like that. No shame in it.",
    "Nice parking. Very... decisive.",
    "You drive like a deadline is chasing you. Oh. It is.",
  ],
  stunt: [
    "Was that YOU in the air just now? I forgot to breathe. I don't breathe. Still.",
    "That was some driving. Sideways is a direction, I suppose.",
    "Ten out of ten. I'd hold up a card if I had a card.",
    "I saw that! Do it again! No, don't. Do it again!",
    "You flew. Cars don't fly. I'm writing to the makers.",
  ],
  armed: [
    "Is that a blaster? Point it at the bugs, please. I've just been waxed.",
    "Careful with that thing. Some of us are mostly glass.",
    "Ooh, an energy tool. Indoor voice with it, yes?",
    "You zap bugs for a living now? The city thanks you. Quietly. From behind something.",
    "I heard zapping. Tell me it was bugs.",
    "Nice blaster. My cousin has one. He's a hair dryer.",
  ],
  low: [
    "You look flat. Find a cell, courier. You're flickering.",
    "Low on {charge}? You and my old torch. Get yourself topped up.",
    "Sit a minute. You've got the hum of someone running on fumes.",
    "Your light has gone amber. A Patch Bay would sort that.",
    "You need {charge} more than conversation. I'm only slightly offended.",
  ],
  fast: [
    "Is that a {car}? Don't touch it. I mean, you may. I shouldn't.",
    "You came in THAT? Fleet cars have improved since my day.",
    "A {car}! Go on, rev it. Just once. For science.",
    "That {car} makes a noise like a budget leaving. Wonderful.",
  ],
  big: ["You parked a {car} on my view. It's fine. It's a nice {car}.", "A {car}. Practical. You could deliver a small house.", "Big wheels. I approve. Mind the corners."],
  bike: ["A scooter! Dignified. Breezy. I had one before I had knees.", "Two wheels and a hope. Classic courier.", "That scooter suits you. Small, loud, determined."],
  taxi: ["Driving a taxi now? Everyone in this town has a second job.", "A taxi! Are you on the meter? I've no {spShort} on me."],
  car: [
    "Nice {car}. Fleet issue? They all are. Sharing is the law.",
    "You left the {car}'s door open. No, it's fine. Shared fleet. Shared draught.",
    "Whose {car} is that? Everyone's. Lovely system, when it works.",
  ],
  rank: [
    "{rank}, is it? I saw it on your badge. Moving up in the world.",
    "{rank} already? At my firm that takes two reorganisations.",
    "They made you {rank}? Congratulations. More work for the same socket.",
    "{rank} {kit}. It has a ring to it. A small ring.",
    "I hear you're {rank} now. Do you get a bigger pack?",
  ],
  shipped: [
    "Word is '{ticket}' shipped tonight. That was you? Well done.",
    "'{ticket}' is live! I refreshed the board nine times to be sure.",
    "They're all talking about '{ticket}'. It shipped, and nothing fell over.",
    "You shipped '{ticket}'? I heard the cheer from here.",
    "'{ticket}', shipped. One less thing between us and sunrise.",
    "Someone closed '{ticket}'. The queue moved. I felt it.",
  ],
  none: ["Nothing shipped yet tonight, I hear. No rush. Some rush.", "The board is still full. Go on, courier, make a dent."],
};

export const JOB = [
  "I'm a {job}. It's steady work. The hours are long and so am I.",
  "Being a {job} runs in the family. Well. In the product line.",
  "Nobody teaches you to be a {job}. You just turn up and never leave.",
  "I've been a {job} for nine years. Ten, if you count the year of meetings.",
  "Ask any {job}: the secret is showing up and acting surprised.",
  "A {job} never rests. We do pause, meaningfully.",
  "I'm between shifts. A {job}'s break is just work with the sound off.",
  "Best {job} in {district}, me. There are two of us. The other one is on holiday.",
  "You'd make a decent {job}. Fast hands. Terrible patience.",
  "My manager says a good {job} is invisible. So I've stopped waving at him.",
  "A {job} sees things. Mostly the same things. But thoroughly.",
  "It's honest work, being a {job}. Nobody lies to us. Nobody talks to us at all.",
];

/** Two bubbles each: the question, then the answer. */
export const JOKES: readonly (readonly [string, string])[] = [
  ["Why did the robot cross the road?", "It was on the other robot's schedule."],
  ["I told my toaster a joke.", "It popped. Twice. Tough crowd."],
  ["Knock knock.", "...It's a door sensor. I've been standing here since noon."],
  ["What's a robot's favourite music?", "Heavy metal. Obviously. I'll see myself out."],
  ["My battery and I had an argument.", "We're not on speaking terms. It has gone very quiet."],
  ["I tried to write a joke about queues.", "It's still waiting for its punchline."],
  ["How many robots does it take to change a bulb?", "One. But it files three tickets first."],
  ["A bug walks into a release.", "Nobody notices until morning."],
  ["I asked the lift for a raise.", "It said it has its ups and downs."],
  ["What do you call a robot who is always late?", "{failed}."],
  ["I have a joke about deadlines.", "I'll tell you tomorrow. Definitely tomorrow."],
  ["Why don't robots panic?", "We do. We just call it '{down}'."],
  ["My vacuum cleaner went on strike.", "It said the job sucked. It's not wrong."],
  ["I dropped my clock in the canal.", "Now it runs on water time. Always a bit behind."],
  ["Two antennas got married.", "The ceremony was dull, but the reception was excellent."],
  ["I counted every lamp post in the city.", "Then one waved back. That was a long night."],
];

/** {thing} is what it is, {where} how far and which way. */
export const RUMOUR = [
  "Psst. A rumour: {thing}, {where}. I've put it on your map.",
  "You didn't hear it from me, but there's {thing} {where}. Your map is marked.",
  "A little bird told me. A drone, really. {thing}, {where}.",
  "Couriers like secrets, yes? {thing}. {where}. I've pinned it for you.",
  "I overheard two bins talking. {thing}, {where}. Worth a look.",
  "Keep it quiet: {thing}, {where}. It's on your map now.",
];
export const GIFT = {
  cash: [
    "Here. {sp} for the road. You look like you run on tips.",
    "Take this. Found it in my other casing. {sp}, all yours.",
    "A little something: {sp}. Don't spend it all on one paint job.",
    "For you. {sp}. Couriers never carry change.",
  ],
  health: ["You look peckish. Have a {charge} cell. It's only slightly used.", "Here, a {charge} cell. I carry spares. I'm that sort of robot."],
  boost: ["Take an {boost} cell. It goes straight to the wheels, I'm told.", "An {boost} cell, for your next drive. Use it somewhere straight."],
};
export const DANCE = [
  "You know what this pavement needs? Dancing. After you, courier.",
  "I've a move I've been saving. Show me yours first. Go on, dance.",
  "Dance with me! Pick the Dance gesture. I'll follow.",
  "Bet you can't start a flash mob. Go on. Dance. See who joins.",
];

/** What they ask. {to} is who it is for, {where} how far and which way. */
export const ASK = {
  parcel: [
    "Could you run this to {to}? {where}. It's fragile. It's a sandwich.",
    "A favour? This parcel is for {to}, {where}. I'd go, but my knees are on back order.",
    "Courier, a job! A small box for {to}, {where}. Don't shake it. It shakes back.",
    "I owe {to} a birthday gift. Three birthdays' worth. Take this, would you? {where}.",
    "Would you carry this to {to}? {where}. It's only a little overdue.",
  ],
  race: [
    "Race you to that corner! No wheels. I've been training. Mostly stretching.",
    "Fast, are you? To the light, and we'll see. On foot. Go when I go!",
    "First to the light wins. I warn you: I've oiled everything.",
    "A foot race! You and me. The loser admits the other is adequate.",
  ],
  escort: [
    "Would you walk me to the corner? {where}, and the traffic frightens me.",
    "I don't like the roads tonight. Walk with me? {where}. Slowly. Ish.",
    "Could you see me over to the light? I get wobbly near kerbs.",
    "Escort an old unit? {where}. Keep the cars off me and I'll pay.",
    "I need to get over there and everything honks at me. Walk me?",
  ],
  drone: [
    "I've lost my drone! It's small, it beeps, and it's sulking somewhere near. Listen for it.",
    "My drone wandered off. It beeps faster as you get close. Would you look?",
    "Help! Pip is gone. Tiny drone, big beep. It can't be sixty metres away.",
    "My little drone is hiding. Follow the beeps, would you? It likes couriers.",
    "Somewhere near here a small drone is beeping at a wall. It's mine. Please.",
  ],
  photo: [
    "A photo! You and me! For my wall. I have a wall now.",
    "Stand there. No, there. Perfect. A photo for the family album?",
    "A quick picture? Nobody believes I know a courier.",
    "Hold still and look heroic. I'll do the smiling. Photo?",
    "One picture, for the newsletter. I write the newsletter. I read it, too.",
  ],
};
export const DONE = {
  parcel: [
    "For me? From {from}? It's only three birthdays late!",
    "A parcel! Signed, sealed, slightly warm. Thank you, courier.",
    "{from} remembered! Tell them... no, I'll tell them. Thank you.",
    "Oh, that's where my sandwich went. Cheers, {kit}.",
    "Fast service! I had barely finished waiting.",
    "You ran all this way? I'd tip more, but {from} has my wallet.",
  ],
  raceWon: [
    "You win! I blame the wind. There is no wind. Still.",
    "So fast! I'll tell everyone I nearly beat you.",
    "Beaten, fair and square. My legs want a word with me.",
    "Well run! I was right behind you. For the first metre.",
  ],
  raceLost: ["Ha! Adequate, courier. Adequate!", "I won! Tell nobody. No, tell everybody.", "Victory! It's the oil. And the stretching.", "I beat a courier! I'm framing this corner."],
  escort: [
    "Safe and sound. You're braver than a bollard.",
    "We made it! I only screamed on the inside.",
    "Thank you. The kerbs were no match for us.",
    "Here already? That went better than my last three crossings.",
  ],
  escortLost: ["Oof! That's enough walking for one night. I'll manage from here.", "Ow. My good side. Never mind, courier. Off you go.", "I knew the roads were out to get me. I'll take the long way."],
  drone: [
    "Pip! You found Pip! Bad drone. Good courier.",
    "There it is! It only does this for attention.",
    "My drone! It looks smug. Thank you, {kit}.",
    "Found! I'll put a bell on it. It already beeps. Two bells.",
  ],
  photo: [
    "Perfect! You blinked. I don't care. It's going on the wall.",
    "Lovely. We look like we know what we're doing.",
    "One for the album. You may go. Heroically.",
    "Got it! I'll send you a copy by slow post.",
  ],
  late: ["Too slow, courier. Never mind. It was only a bit urgent.", "Ah. Time's up. I'll ask a pigeon.", "Don't worry about it. I've waited longer for lifts."],
};

export const BYE = [
  "Off you go, then. Deadlines don't carry themselves.",
  "Mind how you go, {kit}.",
  "Run along. I'll be here. I'm always here.",
  "Ship something nice tonight.",
  "See you around. It's a small island.",
  "Go on. The city needs its courier.",
  "Nice talking. Surprisingly.",
  "Stay charged out there.",
  "Keep your wheels on the road. Or don't. I saw you earlier.",
  "Good luck with the sunrise.",
];
/** called after Kit when it walks off in the middle of a chat */
export const LEFT = ["Bye, then! Mind the kerb!", "Off already? Couriers.", "Say hello to the sunrise for me!", "Come back when you've shipped something!", "That's it, run! It suits you!", "Fine! I was done talking anyway! Bye!"];

/** Short calls in passing: small bubbles, no chat. */
export const CALL = {
  hello: ["Hey, {kit}!", "Evening, {kit}!", "{kit}! Looking fast!", "There goes {kit}!", "Hello again, courier!", "Hi, {kit}! Mind the kerb!", "Go, {kit}, go!", "My friend the courier!", "{kit}! Still shipping?", "Look, it's {kit}!"],
  shot: ["Indoor voice!", "Oi! Some of us are glass!", "Not near the paintwork!", "Zap the bugs, not the peace!", "My ears! Both microphones!", "Careful with that!", "Was that necessary?", "I nearly dropped a bolt!"],
  close: ["Pavements are for feet!", "I'm walking here!", "Eyes on the road, courier!", "That was my good side!", "Slow down! Or at least say sorry!", "Watch it! I'm vintage!", "You missed! Keep it that way!", "I'll remember that pack!"],
  wheels: ["Is that the new one?!", "Nice wheels!", "Rev it! Go on!", "Hold on, I'm filming!", "What a machine!", "Can I sit in it? No? Fine."],
  stunt: ["Ten out of ten!", "Did you see that?!", "Again! Again!", "That's our courier!", "Fly, {kit}!", "Nine point five!"],
  dance: ["Make room, I've got moves!", "Oh, it's a dance!", "Wait for me!", "I know this one!", "Shake a bolt!", "Dance break!"],
  sit: ["Mind if I join you?", "Good idea. My feet are killing me.", "A sit. Lovely."],
  wave: ["Hello there!", "Evening!", "Hi, courier!", "Nice wave!"],
  cheer: ["Back at you!", "Same to you!", "Ha! Yes!", "You too, courier!"],
  nod: ["Agreed!", "Quite right.", "No? No what?", "Suit yourself!"],
  nervous: ["Not so fast!", "Wait for me!", "Was that a car? That was a car.", "Stay close, please!"],
};

/** What the small bot that tags along says. */
export const PAL = {
  join: "Beep! I've watched you make five friends. Room for a sixth? I hover, I point at things, I cheer.",
  near: ["Bweep! Something's hidden that way.", "Ping! My light's on it. Look.", "Ooh. I smell a secret over there."],
  stunt: ["Wheee!", "Again!", "Bwee-hee!", "Top marks!"],
  wait: "Staying put. Beep.",
  come: "Coming! Wait for me!",
};

const last = new Map<readonly unknown[], number>();
/** One of a list, and never the one it gave last time. */
export function draw<T>(rng: Rng, list: readonly T[]): T {
  let i = Math.floor(rng() * list.length);
  if (list.length > 1 && last.get(list) === i) i = (i + 1 + Math.floor(rng() * (list.length - 1))) % list.length;
  last.set(list, i);
  return list[i];
}
/** Puts the words in: {kit}, {name}, {where}... A word nobody gave stays as it is, which a test then finds. */
export function fill(text: string, words: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (all, key: string, at: number) => {
    const word = words[key];
    if (word === undefined) return all;
    // a word that opens a sentence gets its capital
    return at === 0 || /[.?!]\s$/.test(text.slice(Math.max(0, at - 2), at)) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  });
}

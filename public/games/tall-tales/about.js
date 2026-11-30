// Tall Tales: questions about the players. At the start of a game each phone gets one of these and its player
// types the true answer. Later a round is built from it: the others see `q` with the player's name and write lies,
// while the true answer hides among them. { you: asked on the player's own phone, q: shown to everyone, with
// {name} and one "___" blank, decoys: two house lies that would fit most people }.

export const ABOUT = [
  { you: 'The first concert you ever went to was ___.', q: 'The first concert {name} ever went to was ___.', decoys: ['a school talent show', 'an ABBA tribute band'] },
  { you: 'As a kid, you were scared of ___.', q: 'As a kid, {name} was scared of ___.', decoys: ['the vacuum cleaner', 'garden gnomes'] },
  { you: 'Your first pet was called ___.', q: "{name}'s first pet was called ___.", decoys: ['Captain Whiskers', 'Biscuit'] },
  { you: 'The worst job you ever had was ___.', q: 'The worst job {name} ever had was ___.', decoys: ['handing out flyers', 'a mascot costume'] },
  { you: 'Your secret talent is ___.', q: "{name}'s secret talent is ___.", decoys: ['juggling oranges', 'whistling with two fingers'] },
  { you: 'The food you could never eat again is ___.', q: '{name} could never eat ___ again.', decoys: ['canned spaghetti', 'blue cheese'] },
  { you: 'As a kid, you wanted to grow up to be ___.', q: 'As a kid, {name} wanted to grow up to be ___.', decoys: ['an astronaut', 'a lion tamer'] },
  { you: 'The strangest thing in your fridge right now is ___.', q: 'The strangest thing in {name}\'s fridge right now is ___.', decoys: ['a single pickle', 'a birthday candle'] },
  { you: 'If you had a theme song, it would be ___.', q: "{name}'s theme song would be ___.", decoys: ['the Jaws theme', 'Happy Birthday'] },
  { you: 'Your most-used emoji is ___.', q: "{name}'s most-used emoji is ___.", decoys: ['the crying-laughing face', 'the thumbs up'] },
  { you: 'The last thing you bought online was ___.', q: 'The last thing {name} bought online was ___.', decoys: ['phone case', 'socks'] },
  { you: 'Your go-to karaoke song is ___.', q: "{name}'s go-to karaoke song is ___.", decoys: ['Bohemian Rhapsody', 'Dancing Queen'] },
  { you: 'The celebrity people say you look like is ___.', q: 'People say {name} looks like ___.', decoys: ['a young Elvis', 'a cheerful garden gnome'] },
  { you: 'Your guilty-pleasure TV show is ___.', q: "{name}'s guilty-pleasure TV show is ___.", decoys: ['a baking contest', 'a dating show'] },
  { you: 'The weirdest place you have ever fallen asleep is ___.', q: 'The weirdest place {name} has ever fallen asleep is ___.', decoys: ['in a bathtub', 'at a wedding'] },
  { you: 'The first thing you would save in a fire is ___.', q: 'The first thing {name} would save in a fire is ___.', decoys: ['the photo albums', 'a houseplant'] },
  { you: 'Your nickname as a kid was ___.', q: "{name}'s nickname as a kid was ___.", decoys: ['Noodle', 'Shrimp'] },
  { you: 'Your most useless skill is ___.', q: "{name}'s most useless skill is ___.", decoys: ['burping the alphabet', 'folding fitted sheets'] },
  { you: 'Your dream holiday is a trip to ___.', q: "{name}'s dream holiday is a trip to ___.", decoys: ['Iceland', 'a llama farm'] },
  { you: 'The fictional character you relate to most is ___.', q: 'The fictional character {name} relates to most is ___.', decoys: ['Winnie the Pooh', 'Sherlock Holmes'] },
  { you: 'Your pizza topping of choice is ___.', q: "{name}'s pizza topping of choice is ___.", decoys: ['pineapple', 'extra olives'] },
  { you: 'The thing you are weirdly competitive about is ___.', q: '{name} is weirdly competitive about ___.', decoys: ['board games', 'parking spots'] },
  { you: 'The last thing that made you cry was ___.', q: 'The last thing that made {name} cry was ___.', decoys: ['an onion', 'a dog food advert'] },
  { you: 'If you won the lottery, the first thing you would buy is ___.', q: 'If {name} won the lottery, the first thing they would buy is ___.', decoys: ['a hot tub', 'a tiny island'] },
];

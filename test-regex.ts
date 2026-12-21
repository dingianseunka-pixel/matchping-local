const sport = 'soccer';
const re = new RegExp(
    `https://stake\\.com/(?:[a-z]{2}/)?sports/${sport}/[a-z0-9-]+/[a-z0-9-]+`,
    "g",
);
const urls = [
    'https://stake.com/sports/soccer/england/premier-league',
    'https://stake.com/sports/soccer/uefa-champions-league',
    'https://stake.com/sports/soccer/intl/friendly-international',
    'https://stake.com/sports/soccer/spain/la-liga',
];
for (const url of urls) {
    console.log(`"${url}": ${re.test(url)}`);
    re.lastIndex = 0;
}

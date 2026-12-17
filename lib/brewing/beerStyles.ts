const NON_ALCOHOLIC = [
  "Classic Non-Alcohol Ale or Lager",
  "Hoppy Non-Alcohol Beer",
  "Specialty Non-Alcohol Beer",
];

const LIGHT_LAGERS = [
  "American-Style Light Lager",
  "Contemporary American-Style Light Lager",
  "International Light Lager",
  "German-Style Leichtbier",
  "Mexican-Style Light Lager",
  "American-Style Lager",
  "Contemporary American-Style Lager",
  "Rice Lager",
  "Japanese Rice Lager",
  "Cold Lager",
];

const PILSNERS_AND_PALE_LAGERS = [
  "Pilsner",
  "International-Style Pilsener",
  "American Pilsener",
  "American-Style Pilsener",
  "Contemporary American-Style Pilsener",
  "German-Style Pilsener",
  "Czech Pale Lager",
  "Czech Premium Pale Lager",
  "Czech-Style Pale Lager",
  "Italian Pilsner",
  "Italian-Style Pilsener",
  "West Coast Pilsner",
  "West Coast-Style Pilsener",
  "Munich-Style Helles",
  "Helles",
  "Dortmunder Export",
  "Dortmunder or German-Style Festbier",
  "German-Style Festbier",
  "Kellerbier or Zwickelbier",
];

const IPA_FAMILY = [
  "Session IPA",
  "Session India Pale Ale",

  "American IPA",
  "American-Style India Pale Ale",
  "English IPA",
  "English-Style India Pale Ale",
  "Belgian IPA",

  "Black IPA",
  "White IPA",
  "Red IPA",

  "Cold IPA",
  "Brut IPA",

  "Fresh Hop IPA",

  "West Coast IPA",
  "West Coast-Style India Pale Ale",

  "New England IPA",
  "Hazy IPA",
  "Juicy IPA",
  "Juicy or Hazy India Pale Ale",

  "Double IPA",
  "Imperial India Pale Ale",
  "Juicy or Hazy Imperial India Pale Ale",

  "Triple IPA",
  "New England Double IPA",
  "New England Triple IPA",

  "DDH IPA",
  "DDH Double IPA",
  "DDH Hazy IPA",

  "Milkshake IPA",

  "India Pale Wheat Ale",
  "American-Style India Pale Lager",
  "New Zealand India Pale Ale",
];

const AMBER_AND_DARK_LAGERS = [
  "American Amber Lager",
  "American-Style Amber Lager",
  "Vienna Lager",
  "Vienna-Style Lager",
  "International Amber Lager",
  "Franconian-Style Rotbier",
  "Czech-Style Amber Lager",
  "Mexican-Style Amber Lager",

  "Munich-Style Dunkel",
  "Dunkel",
  "German-Style Schwarzbier",
  "Schwarzbier",
  "International Dark Lager",
  "American-Style Dark Lager",
  "European-Style Dark Lager",
  "Czech-Style Dark Lager",
  "Mexican-Style Dark Lager",
];

const BOCKS = [
  "Bock",
  "Traditional German-Style Bock",
  "German-Style Bock",
  "German-Style Heller Bock/Maibock",
  "Maibock",
  "German-Style Doppelbock",
  "Doppelbock",
  "German-Style Eisbock",
  "Eisbock",
  "Weizenbock",
  "South German-Style Weizenbock",
];

const WHEAT_BEERS = [
  "American-Style Wheat Beer",
  "Wheat Beer",
  "Fruit Wheat Beer",

  "South German-Style Wheat Beer",
  "South German-Style Hefeweizen",
  "Hefeweizen",
  "South German-Style Kristal Weizen",
  "South German-Style Bernsteinfarbenes Weizen",
  "South German-Style Dunkel Weizen",
  "Dunkelweizen",
  "Weissbier",

  "German-Style Leichtes Weizen",
  "Hopfenweisse",
];

const HYBRIDS = [
  "German-Style Kölsch",
  "Kölsch",
  "German-Style Altbier",
  "Altbier",
  "California Common Beer",
  "California Common (Steam Beer)",
  "American Cream Ale",
  "Cream Ale",
  "Unfiltered European-Style Ale",
  "Unfiltered European-Style Lager",
];

const PALE_ALES = [
  "Pale Ale",
  "English-Style Pale Ale",
  "Classic English-Style Pale Ale",

  "English Bitter",
  "Ordinary Bitter",
  "Best Bitter",
  "Special Bitter or Best Bitter",
  "Strong Bitter (ESB)",
  "English-Style Extra Special Bitter",
  "English-Style ESB or IPA",
  "American-Style Extra Special Bitter",

  "Golden Ale",
  "Golden or Blonde Ale",
  "Blonde Ale",
  "English Golden Ale",

  "International-Style Pale Ale",
  "American Pale Ale",
  "New England Pale Ale",
  "Juicy or Hazy Pale Ale",

  "Classic Australian-Style Pale Ale",
  "Australian-Style Pale Ale",
  "New Zealand-Style Pale Ale",

  "Extra Pale Ale",
  "XPA",
];

const AMBER_AND_RED_ALES = [
  "Amber Ale",
  "European-Style Amber Ale",
  "American Amber/Red Ale",
  "Red Ale",
  "Irish-Style Red Ale",
  "Strong Red Ale",
  "Double Hoppy Red Ale",
  "Imperial Red Ale",
];

const BELGIAN_ALES = [
  "Belgian Pale Ale",
  "Belgian-Style Speciale Belge",
  "Belgian-Style Blonde Ale",

  "Belgian-Style Abbey Ale",
  "Belgian-Style Dubbel",
  "Other Belgian-Style Abbey Ale",

  "Belgian-Style Tripel",

  "Belgian Strong Ale",
  "Belgian Golden Strong Ale",
  "Belgian-Style Strong Blonde Ale",
  "Belgian-Style Strong Dark Ale",
  "Belgian-Style Strong Specialty Ale",
  "Other Belgian-Style Strong Specialty Ale",
  "Belgian-Style Quadrupel",

  "Belgian-Style Table Beer",
  "Belgian-Style Session Ale",

  "Belgian-Style Witbier",
  "Witbier",
];

const SAISON_AND_FARMHOUSE = [
  "Saison",
  "Classic Saison",
  "Specialty Saison",

  "Finnish-Style Sahti",
  "Swedish-Style Gotlandsdricke",
];

const BROWN_ALES = [
  "Brown Ale",
  "English-Style Brown Ale",
  "American-Style Brown Ale",
  "Mild Ale",
  "English-Style Pale Mild Ale",
  "English-Style Dark Mild Ale",
  "Light Ale",
];

const PORTERS = [
  "Porter",
  "Porter or Stout",

  "Brown Porter",
  "English Porter",
  "American Porter",
  "Robust Porter",
  "Strong Porter",

  "Baltic Porter",
  "Baltic-Style Porter",

  "American-Style Imperial Porter",
  "Pre-Prohibition Porter",
];

const STOUTS = [
  "Classic Irish-Style Dry Stout",
  "Dry Stout",

  "Sweet Stout",
  "Sweet Stout or Cream Stout",
  "Milk Stout",

  "Oatmeal Stout",

  "Coffee Stout",
  "Chocolate Stout",

  "American or Export Stout",
  "American-Style Stout",
  "Export Stout",
  "Foreign Extra Stout",
  "Irish Extra Stout",

  "Imperial Stout",
  "British-Style Imperial Stout",
  "American-Style Imperial Stout",
  "Russian Imperial Stout",

  "Pastry Stout",
  "Maple Stout",
  "Tropical Stout",
  "White Stout",
];

const STRONG_ALES = [
  "Strong Ale",
  "Strong British Ale or Aged Beer",
  "Old Ale",
  "Aged Beer",

  "Scotch Ale (Wee Heavy)",
  "Scottish-Style Ale",
  "Scottish-Style Light Ale",
  "Scottish-Style Heavy Ale",
  "Scottish-Style Export Ale",
  "Unpeated Scotch Ale",
  "Peated Scotch Ale",

  "Barley Wine or Wheat Wine",
  "Barleywine",
  "British-Style Barley Wine Ale",
  "American-Style Barley Wine Ale",
  "American-Style Wheat Wine Ale",

  "American Wheatwine",

  "American-Style Strong Pale Ale",
  "Juicy or Hazy Strong Pale Ale",

  "Other Strong Beer",
  "German-Style Strong Beer",
];

const SOURS = [
  "Sour",
  "Fruited Sour",
  "Kettle Sour",
  "Fruited Kettle Sour",

  "American-Style Sour Ale",
  "American-Style Fruited Sour Ale",

  "Berliner Weisse",
  "Berliner-Style Weisse",
  "Specialty Berliner-Style Weisse",

  "Gose",
  "Leipzig-Style Gose",
  "Contemporary Gose",

  "Catharina Sour",
  "Florida Weisse",
  "Pastry Sour",
  "Smoothie Sour",

  "Belgian-Style or Spontaneous Sour Ale",
  "Other Belgian-Style Sour Ale",

  "Belgian-Style Flanders Oud Bruin or Oud Red Ale",
  "Flanders Red Ale",
  "Oud Bruin",

  "Belgian-Style Lambic",
  "Lambic",

  "Belgian-Style Gueuze",
  "Gueuze",
];

const WILD_AND_BRETT = [
  "Wild Beer",

  "Brett Beer",
  "Mixed-Culture Brett Beer",

  "Contemporary Belgian-Style Spontaneous Fermented Ale",

  "Belgian-Style Fruit Lambic",
  "Belgian-Style Fruit Beer",
];

const SMOKE_BEERS = [
  "Smoked Beer",
  "Smoke Beer",

  "Smoke Porter",

  "Bamberg-Style Weiss Rauchbier",
  "Bamberg-Style Helles Rauchbier",
  "Bamberg-Style Maerzen Rauchbier",
  "Bamberg-Style Märzen Rauchbier",
  "Bamberg-Style Bock Rauchbier",

  "Other Smoke Beer",
];

const SPECIALTY = [
  "Specialty Beer",
  "Experimental Beer",
  "Hybrid/Crossover Beer",
  "Multi-Adjunct Beer",

  "Field Beer",
  "Vegetable Beer",

  "Fruit Beer",
  "American Fruit Beer",

  "Pumpkin or Pumpkin Spice Beer",
  "Chili Beer",

  "Herb and Spice Beer",
  "Herb and Spiced Beer",

  "Honey Beer",

  "Rye Beer",
  "German-Style Rye Ale",
  "Roggenbier (Rye Beer)",

  "Coffee Beer",
  "Coffee Stout or Porter",

  "Chocolate Beer",

  "Dessert or Pastry Beer",

  "Fresh Hop Beer",

  "Specialty India Pale Ale",

  "Craft Malt Beer",

  "Ginjo Beer or Sake-Yeast Beer",

  "Hoppy Lager",
  "American-Style India Pale Lager",
  "Other Hoppy Lager",

  "Classic Gluten-Free Ale or Lager",
  "Hoppy Gluten-Free Beer",
  "Specialty Gluten-Free Beer",

  "Session Beer",

  "American-Style Malt Liquor",
  "Malt Liquor",
];

const HISTORICAL = [
  "Historical Beer",

  "Adambier",

  "Kentucky Common Beer",

  "Grodziskie",

  "Dutch-Style Kuyt Beer",

  "Finnish-Style Sahti",

  "Swedish-Style Gotlandsdricke",

  "Breslau-Style Schoeps",

  "Lichtenhainer",

  "Steinbier",

  "Mumme",
];

const WOOD_AND_BARREL_AGED = [
  "Wood-Aged Beer",

  "Wood- and Barrel-Aged Beer",

  "Wood- and Barrel-Aged Strong Beer",

  "Wood- and Barrel-Aged Strong Stout",

  "Wood- and Barrel-Aged Sour Beer",

  "Fruited Wood- and Barrel-Aged Sour Beer",

  "Wood- and Barrel-Aged Dessert Beer",
];

export const beerStyleOptions = [...new Set([
  ...NON_ALCOHOLIC,
  ...LIGHT_LAGERS,
  ...PILSNERS_AND_PALE_LAGERS,
  ...AMBER_AND_DARK_LAGERS,
  ...BOCKS,
  ...WHEAT_BEERS,
  ...HYBRIDS,
  ...PALE_ALES,
  ...AMBER_AND_RED_ALES,
  ...IPA_FAMILY,
  ...BELGIAN_ALES,
  ...SAISON_AND_FARMHOUSE,
  ...BROWN_ALES,
  ...PORTERS,
  ...STOUTS,
  ...STRONG_ALES,
  ...SOURS,
  ...WILD_AND_BRETT,
  ...SMOKE_BEERS,
  ...SPECIALTY,
  ...HISTORICAL,
  ...WOOD_AND_BARREL_AGED,
])];

// Names from the previous style list, kept valid so saved recipes and batches can still be edited.
const legacyBeerStyleOptions = new Set([
  "Bière de Garde",
  "India Pale Ale (IPA)",
  "Märzen (Oktoberfest)",
  "Stout",
  "American-Style Black Ale",
  "Mexican-Style Pale Lager",
  "American-Style Maerzen/Oktoberfest",
  "Dortmunder/European-Style Export",
  "German-Style Maerzen",
  "German-Style Koelsch",
  "French-Style Biere de Garde",
  "English-Style Summer Ale",
]);

export function isBeerStyle(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (beerStyleOptions.includes(value) || legacyBeerStyleOptions.has(value))
  );
}
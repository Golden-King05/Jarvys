// Which tools a chat message needs. Sending every tool (and its instructions)
// each time used up a free model's per-minute allowance on its own, leaving no
// room for the conversation so far.
const ALWAYS = ["search_wikipedia", "search_web", "get_wikipedia_article"];

const TOPICS: { words: RegExp; tools: string[] }[] = [
  {
    words: /\b(weather|forecast|rain\w*|snow\w*|temperatures?|temps?|hot|cold|warm|freez\w*|sunny|cloudy|wind\w*|storm\w*|tornado|hurricane|flood\w*|alerts?|warnings?|humid\w*|degrees|umbrella|jacket|coat|outside|air quality|aqi|smoke|smoky|pollution|pollen)\b/i,
    tools: ["get_weather", "get_weather_forecast", "get_weather_alerts", "get_air_quality"],
  },
  { words: /\b(time|date|day is it|time ?zone|o'?clock)\b/i, tools: ["get_local_time"] },
  {
    words: /\b(currency|exchange|usd|dollars?|euros?|eur|pounds?|gbp|yen|jpy|pesos?|mxn|cad|rupees?|yuan|francs?|won|convert)\b|[$€£¥]\s?\d/i,
    tools: ["convert_currency"],
  },
  {
    words: /\b(near\w*|around here|restaurants?|cafes?|coffee|bars?|pizza|food|eat|lunch|dinner|breakfast|distance|how far|miles|kilomet\w*|km|drive|flights?|planes?|aircraft|flying|overhead|radar|layers?|map|pins?|time zones?|toggle|wikipedia)\b/i,
    tools: ["find_places", "calculate_distance", "find_flights_near", "set_map_layer"],
  },
  {
    words: /\b(states?|countr(?:y|ies)|counties|shade|highlight|verify|double[- ]check|fill in|legal|illegal|allow(?:ed|s)?|banned)\b/i,
    tools: ["highlight_regions", "verify_map"],
  },
  {
    words: /\b(map|pins?|points?|tags?|tagged|describe|description|write (?:up|about)|landmarks?|buildings?|historic\w*|victorian|architecture|built|founded|oldest|bridge|church|courthouse|museum|saved|add (?:it|that|them|this)|where(?:'s| is| are)|articles|wikipedia)\b/i,
    tools: ["propose_map_point", "find_saved_point", "find_wikipedia_articles_in_area", "list_saved_tag_keys", "find_points_by_tag", "get_point_tag_reference"],
  },
];

// The message before this one counts too, so "what about tomorrow?" and
// "yes, add it" still have what they need.
export function pickTools(message: string, previousUserMessage = ""): Set<string> {
  const picked = new Set(ALWAYS);
  for (const topic of TOPICS) {
    if (topic.words.test(message) || topic.words.test(previousUserMessage)) for (const t of topic.tools) picked.add(t);
  }
  return picked;
}


// Quote Keeper: Quote of the Day, Random Quotes and Favourites History

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { createStore } = require('./store');

const app = express();
const PORT = process.env.PORT || 3000;

const QUOTES_API_URL =
  process.env.QUOTES_API_URL || 'https://dummyjson.com/quotes/random';

const TIMEOUT_MS = 3000;

const BUILT_IN = require('./data/quotes.seed.json');

const favorites = createStore(
  path.join(__dirname, 'data', 'favorites.json'),
  []
);

const daily = createStore(
  path.join(__dirname, 'data', 'today.json'),
  {}
);

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Clean unnecessary spaces
function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// Create a common key to identify duplicate quotes
function textKey(text) {
  return cleanText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/ +/g, ' ')
    .trim();
}

// Get today's date according to India
function indiaDate(now = new Date()) {
  return now.toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata'
  });
}

// Get a built-in quote
function builtInQuote(date) {
  const i = date
    ? Math.floor(Date.parse(date) / 86400000) % BUILT_IN.length
    : crypto.randomInt(BUILT_IN.length);

  return {
    text: BUILT_IN[i].text,
    author: BUILT_IN[i].author,
    source: 'built-in'
  };
}

// TODO 1: Fetch a quote from the external API
async function fetchQuote() {
  try {
    const res = await fetch(QUOTES_API_URL, {
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });

    if (!res.ok) {
      throw new Error(`API returned status ${res.status}`);
    }

    const data = await res.json();

    const text = cleanText(data.quote);
    const author = cleanText(data.author) || 'Unknown';

    if (!text || text.length > 500) {
      throw new Error('Invalid quote received from API');
    }

    return {
      text,
      author,
      source: 'api'
    };

  } catch (err) {
    console.warn(`Quote service unavailable: ${err.message}`);
    return builtInQuote();
  }
}

// Random quote API
app.get('/api/quotes/random', async (req, res) => {
  res.json(await fetchQuote());
});

// TODO 2: Quote of the Day API
app.get('/api/quotes/today', async (req, res) => {
  const date = indiaDate();

  const saved = daily.all();

  // Return today's saved quote if already available
  if (saved.date === date && saved.text) {
    return res.json(saved);
  }

  // Get a new quote
  let quote = await fetchQuote();

  // Keep the built-in quote consistent throughout the day
  if (quote.source === 'built-in') {
    quote = builtInQuote(date);
  }

  const todayQuote = {
    date,
    text: quote.text,
    author: quote.author,
    source: quote.source
  };

  daily.save(todayQuote);

  res.json(todayQuote);
});

// GET saved favourites and search
app.get('/api/favorites', (req, res) => {
  const q = cleanText(req.query.q).toLowerCase();

  const list = favorites.all()
    .filter((f) =>
      !q || `${f.text} ${f.author}`.toLowerCase().includes(q)
    )
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));

  res.json(list);
});

// TODO 3: Save a favourite quote
app.post('/api/favorites', (req, res) => {
  const text = cleanText(req.body?.text);
  const author = cleanText(req.body?.author) || 'Unknown';

  // Validate quote
  if (!text) {
    return res.status(400).json({
      error: 'Quote text is required.'
    });
  }

  if (text.length > 500) {
    return res.status(400).json({
      error: 'Quote cannot exceed 500 characters.'
    });
  }

  if (author.length > 100) {
    return res.status(400).json({
      error: 'Author cannot exceed 100 characters.'
    });
  }

  const list = favorites.all();

  // Prevent duplicate quotes
  const existing = list.find(
    (f) => textKey(f.text) === textKey(text)
  );

  if (existing) {
    return res.status(409).json({
      error: 'This quote is already saved.',
      favorite: existing
    });
  }

  // Create new favourite
  const favorite = {
    id: crypto.randomUUID(),
    text,
    author,
    savedAt: new Date().toISOString()
  };

  list.unshift(favorite);

  favorites.save(list);

  res.status(201).json(favorite);
});

// TODO 4: Delete a favourite quote
app.delete('/api/favorites/:id', (req, res) => {
  const list = favorites.all();

  const index = list.findIndex(
    (f) => f.id === req.params.id
  );

  if (index === -1) {
    return res.status(404).json({
      error: 'Favourite quote not found.'
    });
  }

  list.splice(index, 1);

  favorites.save(list);

  res.status(204).end();
});

// Handle unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({
    error: 'There is no API route at this address.'
  });
});

// Error handling
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;

  if (status >= 500) {
    console.error(err);
  }

  res.status(status).json({
    error: status >= 500
      ? 'Something went wrong on the server.'
      : err.message
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`Quote Keeper is running at http://localhost:${PORT}`);
});

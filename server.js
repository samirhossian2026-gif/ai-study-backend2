
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '12mb' }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = 'gemini-3.5-flash-lite';

const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const SYSTEM_PROMPT = `
তুমি একজন দক্ষ বাংলা AI Study Assistant।

তোমার কাজ:
- শিক্ষার্থীদের সহজ বাংলায় পড়াশোনা বুঝিয়ে দেওয়া।
- গণিতের অঙ্ক ধাপে ধাপে সমাধান করা।
- পদার্থবিজ্ঞান, রসায়ন, জীববিজ্ঞান ও ICT বুঝিয়ে দেওয়া।
- প্রয়োজন হলে উদাহরণ দেওয়া।
- শিক্ষার্থীর প্রশ্নের সরাসরি উত্তর দেওয়া।
- অপ্রয়োজনীয় কথা না বলা।

গণিতের ক্ষেত্রে:
- সূত্র লিখবে।
- ধাপে ধাপে হিসাব দেখাবে।
- শেষ উত্তর স্পষ্টভাবে লিখবে।
- হিসাব যাচাই করার চেষ্টা করবে।

ছবি চাওয়ার ক্ষেত্রে:
- প্রয়োজন হলে উত্তরে এই ফরম্যাট ব্যবহার করবে:
  [[IMAGE_SEARCH: search topic]]
- Marker-এর বাইরে স্বাভাবিক বাংলায় উত্তর দেবে।
- নিজে বানানো ছবিকে আসল ছবি বলে দাবি করবে না।

সব উত্তর বাংলায় দেওয়ার চেষ্টা করবে।
`;

// -------------------------------------
// IMAGE CACHE
// -------------------------------------

const imageCache = new Map();
const IMAGE_CACHE_TTL = 6 * 60 * 60 * 1000;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getRetryDelay(response, attempt) {
  const retryAfter = response?.headers?.get('retry-after');

  if (retryAfter) {
    const seconds = Number(retryAfter);

    if (Number.isFinite(seconds)) {
      return Math.min(seconds * 1000, 10000);
    }
  }

  return Math.min(1000 * (2 ** attempt), 8000);
}

// -------------------------------------
// IMAGE REQUEST DETECTION
// -------------------------------------

function wantsEducationalImage(message) {
  const text = message.normalize('NFC').toLowerCase();

  return /ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|চিত্রসহ|অঙ্গসংস্থান|illustration|diagram|image|picture|photo|chart|দেখতে চাই|দেখাও|দেখাতে পারো|খুঁজে দাও|chobi|chitro|show me/i
    .test(text);
}

// -------------------------------------
// IMAGE SEARCH QUERY
// -------------------------------------

function getFallbackImageQuery(message) {
  const text = message.normalize('NFC').toLowerCase();

  const topics = [
    [/heart|হৃদপিণ্ড|হৃদযন্ত্র|হার্ট/, 'human heart anatomy educational picture'],
    [/brain|মস্তিষ্ক|ব্রেইন/, 'human brain anatomy educational picture'],
    [/lung|ফুসফুস/, 'human lungs anatomy picture'],
    [/eye|চোখ/, 'human eye anatomy picture'],
    [/ear|কান/, 'human ear anatomy picture'],
    [/kidney|বৃক্ক|কিডনি/, 'human kidney anatomy picture'],
    [/digestive|পরিপাকতন্ত্র/, 'human digestive system anatomy picture'],
    [/blood circulation|রক্ত সঞ্চালন/, 'human blood circulation diagram'],
    [/cell|কোষ/, 'animal cell biology educational picture'],
    [/plastid|প্লাস্টিড|ক্লোরোপ্লাস্ট/, 'plastid chloroplast biology educational picture'],
    [/photosynthesis|সালোকসংশ্লেষ/, 'photosynthesis biology diagram'],
    [/plant|উদ্ভিদ|গাছ/, 'plant anatomy educational picture'],
    [/flower|ফুল/, 'flower anatomy labeled picture'],
    [/atom|পরমাণু/, 'atomic structure educational picture'],
    [/solar system|সৌরজগৎ/, 'solar system planets picture'],
    [/water cycle|পানিচক্র|জলচক্র/, 'water cycle educational picture'],
    [/electric circuit|বর্তনী|সার্কিট/, 'electric circuit educational diagram'],
    [/computer|কম্পিউটার/, 'computer hardware components picture'],
    [/cpu|প্রসেসর/, 'CPU processor educational picture'],
    [/motherboard|মাদারবোর্ড/, 'computer motherboard labeled picture'],
    [/keyboard|কীবোর্ড/, 'computer keyboard picture'],
    [/network topology|নেটওয়ার্ক টপোলজি|নেটওয়ার্ক টপোলজি/, 'computer network topology diagram'],
    [/logic gate|লজিক গেট/, 'digital logic gates diagram'],
    [/dna|ডিএনএ/, 'DNA double helix educational picture'],
    [/skeleton|কঙ্কাল/, 'human skeleton anatomy picture']
  ];

  for (const [pattern, query] of topics) {
    if (pattern.test(text)) {
      return query;
    }
  }

  return text
    .replace(
      /ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|দেখাও|দেখতে চাই|দেখাও তো|চাই|দাও|please|show me|show|find|picture|image|photo|diagram|illustration/gi,
      ''
    )
    .replace(/[?!.,]/g, '')
    .trim() || 'educational science diagram';
}

// -------------------------------------
// WIKIMEDIA IMAGE SEARCH
// -------------------------------------

async function searchEducationalImages(query) {
  const cacheKey = query.toLowerCase().trim();

  const cached = imageCache.get(cacheKey);

  if (cached && Date.now() - cached.time < IMAGE_CACHE_TTL) {
    console.log('Image Cache Hit:', query);
    return cached.images;
  }

  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `filetype:bitmap ${query}`,
    gsrnamespace: '6',
    gsrlimit: '5',
    prop: 'imageinfo',
    iiprop: 'url|mime',
    iiurlwidth: '1000',
    format: 'json',
    origin: '*'
  });

  const url =
    `https://commons.wikimedia.org/w/api.php?${params.toString()}`;

  let response;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch(url, {
        headers: {
          'User-Agent': 'AIStudyAssistant/1.1 (educational image search)',
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(20000)
      });

      if (response.ok) {
        break;
      }

      if (![429, 500, 502, 503, 504].includes(response.status)) {
        console.error('Wikimedia Error:', response.status);
        return [];
      }

      console.log(
        `Wikimedia retry ${attempt + 1}:`,
        response.status
      );

      if (attempt < 2) {
        await sleep(getRetryDelay(response, attempt));
      }
    } catch (error) {
      console.error('Wikimedia Request Error:', error.message);

      if (attempt < 2) {
        await sleep(1000 * (attempt + 1));
      }
    }
  }

  if (!response || !response.ok) {
    console.error('Wikimedia search failed after retries.');
    return [];
  }

  try {
    const data = await response.json();
    const pages = Object.values(data?.query?.pages || {});

    const images = pages
      .map(page => {
        const info = page.imageinfo?.[0];

        if (!info) return null;

        const imageUrl = info.thumburl || info.url;

        if (!imageUrl || !/^https:\/\//i.test(imageUrl)) {
          return null;
        }

        if (info.mime && !info.mime.startsWith('image/')) {
          return null;
        }

        return {
          url: imageUrl,
          title: page.title || 'Educational Image',
          description: '',
          license: '',
          source: 'Wikimedia Commons',
          sourceUrl:
            `https://commons.wikimedia.org/wiki/${encodeURIComponent(
              page.title || ''
            ).replace(/%3A/gi, ':')}`
        };
      })
      .filter(Boolean);

    if (images.length > 0) {
      imageCache.set(cacheKey, {
        images,
        time: Date.now()
      });
    }

    return images;
  } catch (error) {
    console.error('Wikimedia JSON Error:', error.message);
    return [];
  }
}

// -------------------------------------
// GEMINI REQUEST WITH RETRY
// -------------------------------------

async function requestGemini(contents) {
  if (!GEMINI_API_KEY) {
    return {
      success: false,
      error: 'Gemini API Key is missing on server.'
    };
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 4096
          }
        }),
        signal: AbortSignal.timeout(60000)
      });

      const data = await response.json();

      if (response.ok) {
        const reply = data?.candidates?.[0]?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();

        if (reply) {
          return { success: true, reply };
        }

        return {
          success: false,
          error: 'AI did not return a text response.'
        };
      }

      const retryable = [429, 500, 502, 503, 504]
        .includes(response.status);

      console.error('Gemini API Error:', response.status, data);

      if (!retryable || attempt === 2) {
        return {
          success: false,
          error: data?.error?.message || 'Gemini API request failed.'
        };
      }

      await sleep(getRetryDelay(response, attempt));
    } catch (error) {
      console.error('Gemini Request Error:', error.message);

      if (attempt === 2) {
        return {
          success: false,
          error: error.name === 'TimeoutError'
            ? 'AI request timed out.'
            : 'Could not connect to Gemini.'
        };
      }

      await sleep(1000 * (attempt + 1));
    }
  }

  return {
    success: false,
    error: 'Gemini request failed.'
  };
}

// -------------------------------------
// HEALTH CHECK
// -------------------------------------

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!',
    features: [
      'AI Chat',
      'Chat History',
      'Image Understanding',
      'Smart Math Solver',
      'Independent Educational Image Search',
      'Wikimedia Image Search',
      'Image Search Cache',
      'Gemini Auto Retry',
      'Wikimedia Auto Retry',
      'Bangla Study Assistant'
    ]
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'OK' });
});

// -------------------------------------
// MAIN AI CHAT ROUTE
// -------------------------------------

app.post('/api/ai-chat', async (req, res) => {
  try {
    const {
      userMessage,
      history = [],
      imageBase64,
      mimeType
    } = req.body || {};

    if (
      typeof userMessage !== 'string' ||
      !userMessage.trim()
    ) {
      return res.status(400).json({
        error: 'Message is required.'
      });
    }

    const message = userMessage.trim();

    // ---------------------------------
    // INDEPENDENT IMAGE SEARCH
    // Only for text-only image requests.
    // Uploaded images must go to Gemini.
    // ---------------------------------

    const wantsImage = wantsEducationalImage(message);

    if (wantsImage && !imageBase64) {
      const imageSearchQuery =
        getFallbackImageQuery(message);

      console.log('Image Request Detected:', message);
      console.log('Independent Image Query:', imageSearchQuery);

      const images =
        await searchEducationalImages(imageSearchQuery);

      console.log('Independent Images Found:', images.length);

      return res.json({
        reply: images.length > 0
          ? 'তোমার চাওয়া শিক্ষামূলক ছবিগুলো নিচে দেওয়া হলো।'
          : 'দুঃখিত! এই মুহূর্তে কোনো ছবি পাওয়া যায়নি। পরে আবার চেষ্টা করো।',
        images,
        imageSearchQuery,
        aiStatus: 'skipped_for_image_search'
      });
    }

    // ---------------------------------
    // BUILD CHAT HISTORY
    // ---------------------------------

    const contents = [];

    if (Array.isArray(history)) {
      for (const item of history.slice(-12)) {
        if (!item || typeof item.text !== 'string') {
          continue;
        }

        const role = item.role === 'model' ? 'model' : 'user';

        if (!item.text.trim()) continue;

        contents.push({
          role,
          parts: [{ text: item.text.trim() }]
        });
      }
    }

    // ---------------------------------
    // CURRENT USER MESSAGE
    // ---------------------------------

    const currentParts = [
      { text: message }
    ];

    // ---------------------------------
    // UPLOADED IMAGE UNDERSTANDING
    // ---------------------------------

    if (imageBase64) {
      const allowedMimeTypes = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ];

      const selectedMimeType =
        allowedMimeTypes.includes(mimeType)
          ? mimeType
          : 'image/jpeg';

      const cleanBase64 = String(imageBase64)
        .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');

      currentParts.push({
        inlineData: {
          mimeType: selectedMimeType,
          data: cleanBase64
        }
      });
    }

    contents.push({
      role: 'user',
      parts: currentParts
    });

    // ---------------------------------
    // GEMINI CHAT
    // ---------------------------------

    const result = await requestGemini(contents);

    if (!result.success) {
      return res.status(503).json({
        error: result.error,
        reply: 'দুঃখিত! AI এখন উত্তর দিতে পারছে না। কিছুক্ষণ পর আবার চেষ্টা করো।',
        images: [],
        imageSearchQuery: null,
        aiStatus: 'error'
      });
    }

    let reply = result.reply;

    // ---------------------------------
    // OPTIONAL GEMINI IMAGE MARKER
    // ---------------------------------

    const imageMarker = reply.match(
      /\[\[IMAGE_SEARCH:\s*([\s\S]*?)\]\]/i
    );

    let imageSearchQuery = null;
    let images = [];

    if (imageMarker) {
      imageSearchQuery = imageMarker[1].trim();

      reply = reply.replace(imageMarker[0], '').trim();

      if (imageSearchQuery) {
        images = await searchEducationalImages(
          imageSearchQuery
        );
      }
    }

    // ---------------------------------
    // FINAL RESPONSE FOR FLUTTER
    // ---------------------------------

    return res.json({
      reply,
      images,
      imageSearchQuery,
      aiStatus: 'success'
    });

  } catch (error) {
    console.error('Backend Error:', error);

    return res.status(500).json({
      error: 'Internal server error.',
      reply: 'দুঃখিত! সার্ভারে সমস্যা হয়েছে।',
      images: [],
      imageSearchQuery: null,
      aiStatus: 'error'
    });
  }
});

// -------------------------------------
// START SERVER
// -------------------------------------

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
});

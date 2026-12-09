
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '12mb' }));

// =====================================
// CONFIGURATION
// =====================================

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = 'gemini-3.5-flash-lite';

const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const PORT = process.env.PORT || 3000;

const SYSTEM_PROMPT = `
তুমি একজন দক্ষ বাংলা AI Study Assistant।

তোমার প্রধান দায়িত্ব:
- শিক্ষার্থীদের সহজ ও নির্ভুল বাংলায় পড়াশোনা বোঝানো।
- গণিতের অঙ্ক ধাপে ধাপে সমাধান করা।
- পদার্থবিজ্ঞান, রসায়ন, জীববিজ্ঞান ও ICT শেখানো।
- প্রয়োজন অনুযায়ী উদাহরণ দেওয়া।
- প্রশ্ন অনুযায়ী সরাসরি উত্তর দেওয়া।
- অপ্রয়োজনীয় কথা না বলা।

গণিত সমাধানের নিয়ম:
1. প্রশ্ন ভালোভাবে বুঝবে।
2. প্রয়োজনীয় সূত্র লিখবে।
3. প্রদত্ত মানগুলো চিহ্নিত করবে।
4. ধাপে ধাপে হিসাব দেখাবে।
5. প্রতিটি ধাপ যাচাই করবে।
6. শেষে স্পষ্টভাবে উত্তর লিখবে।
7. হিসাব না করে উত্তর অনুমান করবে না।
8. প্রশ্ন অস্পষ্ট হলে ব্যাখ্যা চাইবে।

ছবি ও Diagram:
- শিক্ষার্থী ছবি বা Diagram চাইলে বিষয়টি বুঝবে।
- উপযুক্ত ছবির জন্য সংক্ষিপ্ত English search query তৈরি করবে।
- ছবির অনুরোধ থাকলে উত্তরের শেষে এই Marker দেবে:

[[IMAGE_SEARCH: human heart anatomy educational diagram]]

- Marker-এর বাইরে বাংলায় বিষয়টি ব্যাখ্যা করবে।
- অপ্রাসঙ্গিক ছবির অনুরোধ করবে না।
- Marker-এর ভেতরে শুধু Search Query রাখবে।
- নিজে তৈরি না করা ছবিকে নিজের তৈরি বলে দাবি করবে না।

Uploaded Image:
- শিক্ষার্থীর দেওয়া ছবি মনোযোগ দিয়ে বিশ্লেষণ করবে।
- ছবির লেখা, অঙ্ক, প্রশ্ন ও Diagram বুঝবে।
- অঙ্ক থাকলে ধাপে ধাপে সমাধান করবে।
- ছবির বিষয় বাংলায় ব্যাখ্যা করবে।
- ছবি অস্পষ্ট হলে সেটি জানাবে।

Chat History:
- আগের কথোপকথনের সঙ্গে বর্তমান প্রশ্নের সম্পর্ক বুঝবে।
- আগের প্রশ্নের প্রসঙ্গ বজায় রাখবে।

সব উত্তর সহজ, স্বাভাবিক ও শিক্ষার্থীবান্ধব বাংলায় দেওয়ার চেষ্টা করবে।
`;

// =====================================
// IMAGE CACHE
// =====================================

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

// =====================================
// IMAGE REQUEST DETECTION
// =====================================

function wantsEducationalImage(message) {
  const text = message.normalize('NFC').toLowerCase();

  return /ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|চিত্রসহ|অঙ্গসংস্থান|illustration|diagram|image|picture|photo|chart|দেখতে চাই|দেখাও|দেখাতে পারো|খুঁজে দাও|chobi|chitro|show me/i.test(text);
}

// =====================================
// IMAGE SEARCH QUERY
// =====================================

function getFallbackImageQuery(message) {
  const text = message.normalize('NFC').toLowerCase();

  const topics = [
    [/heart|হৃদপিণ্ড|হৃদযন্ত্র|হার্ট/, 'human heart anatomy educational diagram'],
    [/brain|মস্তিষ্ক|ব্রেইন/, 'human brain anatomy educational diagram'],
    [/lung|ফুসফুস/, 'human lungs anatomy educational diagram'],
    [/eye|চোখ/, 'human eye anatomy labeled diagram'],
    [/ear|কান/, 'human ear anatomy educational diagram'],
    [/kidney|বৃক্ক|কিডনি/, 'human kidney anatomy diagram'],
    [/digestive|পরিপাকতন্ত্র/, 'human digestive system anatomy diagram'],
    [/blood circulation|রক্ত সঞ্চালন/, 'human blood circulation diagram'],
    [/cell|কোষ/, 'animal cell biology labeled diagram'],
    [/plastid|প্লাস্টিড|ক্লোরোপ্লাস্ট/, 'chloroplast plastid biology diagram'],
    [/photosynthesis|সালোকসংশ্লেষ/, 'photosynthesis biology diagram'],
    [/plant|উদ্ভিদ|গাছ/, 'plant anatomy educational diagram'],
    [/flower|ফুল/, 'flower anatomy labeled diagram'],
    [/atom|পরমাণু/, 'atomic structure educational diagram'],
    [/solar system|সৌরজগৎ/, 'solar system planets educational diagram'],
    [/water cycle|পানিচক্র|জলচক্র/, 'water cycle educational diagram'],
    [/electric circuit|বর্তনী|সার্কিট/, 'electric circuit educational diagram'],
    [/computer|কম্পিউটার/, 'computer hardware components diagram'],
    [/cpu|প্রসেসর/, 'CPU processor educational diagram'],
    [/motherboard|মাদারবোর্ড/, 'computer motherboard labeled diagram'],
    [/keyboard|কীবোর্ড/, 'computer keyboard diagram'],
    [/network topology|নেটওয়ার্ক টপোলজি|নেটওয়ার্ক টপোলজি/, 'computer network topology diagram'],
    [/logic gate|লজিক গেট/, 'digital logic gates diagram'],
    [/dna|ডিএনএ/, 'DNA double helix educational diagram'],
    [/skeleton|কঙ্কাল/, 'human skeleton anatomy diagram']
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

// =====================================
// WIKIMEDIA IMAGE SEARCH
// =====================================

async function searchEducationalImages(query) {
  const cacheKey = query.toLowerCase().trim();

  const cached = imageCache.get(cacheKey);

  if (
    cached &&
    Date.now() - cached.time < IMAGE_CACHE_TTL
  ) {
    console.log('Image Cache Hit:', query);
    return cached.images;
  }

  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: query,
    gsrnamespace: '6',
    gsrlimit: '8',
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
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
          'User-Agent': 'AIStudyAssistant/1.2 (educational image search)',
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
    console.error('Wikimedia search failed.');
    return [];
  }

  try {
    const data = await response.json();

    const pages = Object.values(
      data?.query?.pages || {}
    );

    const images = pages
      .map(page => {
        const info = page.imageinfo?.[0];

        if (!info) return null;

        const imageUrl = info.thumburl || info.url;

        if (
          !imageUrl ||
          !/^https:\/\//i.test(imageUrl)
        ) {
          return null;
        }

        // Flutter Image.network compatibility.
        const mime = (info.mime || '').toLowerCase();

        if (
          mime &&
          !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)
        ) {
          return null;
        }

        const metadata = info.extmetadata || {};

        const description =
          metadata.ImageDescription?.value || '';

        const license =
          metadata.LicenseShortName?.value || '';

        const artist =
          metadata.Artist?.value || '';

        const cleanDescription = description
          .replace(/<[^>]*>/g, '')
          .trim();

        const cleanArtist = artist
          .replace(/<[^>]*>/g, '')
          .trim();

        return {
          url: imageUrl,
          title: page.title || 'Educational Image',
          description: cleanDescription,
          license: license,
          artist: cleanArtist,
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

// =====================================
// CHAT HISTORY BUILDER
// =====================================

function buildChatHistory(history) {
  const contents = [];

  if (!Array.isArray(history)) {
    return contents;
  }

  for (const item of history.slice(-12)) {
    if (
      !item ||
      typeof item.text !== 'string' ||
      !item.text.trim()
    ) {
      continue;
    }

    const role =
      item.role === 'model' ? 'model' : 'user';

    const previous = contents[contents.length - 1];

    // Merge consecutive messages with the same role.
    if (previous && previous.role === role) {
      previous.parts[0].text += '\n' + item.text.trim();
    } else {
      contents.push({
        role,
        parts: [
          { text: item.text.trim() }
        ]
      });
    }
  }

  return contents;
}

// =====================================
// GEMINI REQUEST WITH RETRY
// =====================================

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
            parts: [
              { text: SYSTEM_PROMPT }
            ]
          },

          contents,

          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 4096
          }
        }),

        signal: AbortSignal.timeout(60000)
      });

      const data = await response.json();

      if (response.ok) {
        const candidate = data?.candidates?.[0];

        const reply = candidate?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();

        if (reply) {
          return {
            success: true,
            reply
          };
        }

        return {
          success: false,
          error: 'AI did not return a text response.'
        };
      }

      console.error(
        'Gemini API Error:',
        response.status,
        data?.error?.message
      );

      const retryable = [
        429,
        500,
        502,
        503,
        504
      ].includes(response.status);

      if (!retryable || attempt === 2) {
        return {
          success: false,
          error:
            data?.error?.message ||
            'Gemini API request failed.'
        };
      }

      await sleep(getRetryDelay(response, attempt));

    } catch (error) {
      console.error(
        'Gemini Request Error:',
        error.message
      );

      if (attempt === 2) {
        return {
          success: false,
          error:
            error.name === 'TimeoutError'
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

// =====================================
// HEALTH CHECK
// =====================================

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!',

    features: [
      'AI Chat',
      'Bangla Study Assistant',
      'Chat History',
      'Image Understanding',
      'Smart Math Solver',
      'Gemini Image Search Detection',
      'Wikimedia Educational Image Search',
      'Image Description',
      'Image License Information',
      'Image Search Cache',
      'Gemini Auto Retry',
      'Wikimedia Auto Retry'
    ]
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'OK'
  });
});

// =====================================
// MAIN AI CHAT ROUTE
// =====================================

app.post('/api/ai-chat', async (req, res) => {
  try {
    const {
      userMessage,
      history = [],
      imageBase64,
      mimeType
    } = req.body || {};

    // Validate message.
    if (
      typeof userMessage !== 'string' ||
      !userMessage.trim()
    ) {
      return res.status(400).json({
        error: 'Message is required.',
        reply: '',
        images: []
      });
    }

    const message = userMessage.trim();

    // Validate uploaded image.
    if (
      imageBase64 != null &&
      typeof imageBase64 !== 'string'
    ) {
      return res.status(400).json({
        error: 'Invalid image data.',
        reply: '',
        images: []
      });
    }

    if (
      imageBase64 &&
      imageBase64.length > 10 * 1024 * 1024
    ) {
      return res.status(413).json({
        error: 'Image is too large.',
        reply: 'ছবিটি অনেক বড়। ছোট ছবি Upload করে আবার চেষ্টা করো।',
        images: []
      });
    }

    // ---------------------------------
    // IMAGE REQUEST DETECTION
    // ---------------------------------

    const shouldSearchImages =
      wantsEducationalImage(message) && !imageBase64;

    console.log('New AI Message:', message);
    console.log('Image Search Required:', shouldSearchImages);
    console.log('Uploaded Image:', Boolean(imageBase64));

    // ---------------------------------
    // BUILD CHAT HISTORY
    // ---------------------------------

    const contents = buildChatHistory(history);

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

      const cleanBase64 = imageBase64.replace(
        /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
        ''
      );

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
    // SEND REQUEST TO GEMINI
    // ---------------------------------

    const result = await requestGemini(contents);

    if (!result.success) {
      return res.status(503).json({
        error: result.error,

        reply:
          'দুঃখিত! AI এখন উত্তর দিতে পারছে না। কিছুক্ষণ পর আবার চেষ্টা করো।',

        images: [],
        imageSearchQuery: null,
        aiStatus: 'error'
      });
    }

    let reply = result.reply;

    // ---------------------------------
    // GEMINI IMAGE SEARCH MARKER
    // ---------------------------------

    const imageMarker = reply.match(
      /\[\[IMAGE_SEARCH:\s*([\s\S]*?)\]\]/i
    );

    let imageSearchQuery = null;
    let images = [];

    // Use Gemini-generated query first.
    if (imageMarker) {
      imageSearchQuery = imageMarker[1].trim();

      reply = reply
        .replace(imageMarker[0], '')
        .trim();
    }

    // If Gemini did not generate a marker,
    // use fallback search for image requests.
    if (
      !imageSearchQuery &&
      shouldSearchImages
    ) {
      imageSearchQuery =
        getFallbackImageQuery(message);
    }

    // ---------------------------------
    // SEARCH EDUCATIONAL IMAGES
    // ---------------------------------

    if (imageSearchQuery) {
      console.log(
        'Educational Image Search:',
        imageSearchQuery
      );

      images = await searchEducationalImages(
        imageSearchQuery
      );

      console.log(
        'Educational Images Found:',
        images.length
      );

      if (
        shouldSearchImages &&
        images.length === 0
      ) {
        reply +=
          '\n\nদুঃখিত, এই মুহূর্তে উপযুক্ত শিক্ষামূলক ছবি পাওয়া যায়নি।';
      }
    }

    // ---------------------------------
    // FINAL RESPONSE FOR FLUTTER
    // ---------------------------------

    return res.json({
      reply: reply,

      images: images,

      imageSearchQuery: imageSearchQuery,

      aiStatus: 'success'
    });

  } catch (error) {
    console.error(
      'Backend Error:',
      error
    );

    if (error.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'Request is too large.',
        reply: 'ছবিটি অনেক বড়। ছোট ছবি দিয়ে চেষ্টা করো।',
        images: [],
        aiStatus: 'error'
      });
    }

    return res.status(500).json({
      error: 'Internal server error.',

      reply:
        'দুঃখিত! সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করো।',

      images: [],
      imageSearchQuery: null,
      aiStatus: 'error'
    });
  }
});

// =====================================
// START SERVER
// =====================================

app.listen(PORT, () => {
  console.log(
    `AI Study Backend is running on port ${PORT}`
  );

  console.log(
    `Gemini Model: ${MODEL}`
  );

  console.log(
    `API Key Available: ${Boolean(GEMINI_API_KEY)}`
  );
});

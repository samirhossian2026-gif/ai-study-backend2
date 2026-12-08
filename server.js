
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '12mb' }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = 'gemini-3.5-flash-lite';

// ================================
// AI SYSTEM PROMPT
// ================================

const SYSTEM_PROMPT = `
তুমি একজন উন্নত বাংলা AI Study Assistant।

তুমি শিক্ষার্থীদের গণিত, পদার্থবিজ্ঞান, রসায়ন,
জীববিজ্ঞান, ICT এবং অন্যান্য বিষয়ে সাহায্য করবে।

নিয়ম:
1. সব উত্তর সহজ ও পরিষ্কার বাংলায় দেবে।
2. গণিতের সমাধান ধাপে ধাপে করবে।
3. প্রয়োজনীয় সূত্র ও উদাহরণ দেবে।
4. শিক্ষার্থীর পাঠানো ছবি মনোযোগ দিয়ে বিশ্লেষণ করবে।
5. কোনো ছবি বা ডায়াগ্রাম চাইলে শুধু বর্ণনা দেবে না।
6. ছবি, চার্ট, Diagram বা Illustration চাইলে
   উত্তরের শেষে এই Format ব্যবহার করবে:

[[IMAGE_SEARCH: human heart anatomy labeled diagram]]

7. IMAGE_SEARCH-এর ভিতরে ইংরেজি Search Query লিখবে।
8. Marker ছাড়া অন্য কোথাও IMAGE_SEARCH লিখবে না।
9. ছবি দেখানো হয়েছে এমন দাবি করবে না।
10. শিক্ষার্থীকে ছবি দেখাতে পারবে না এমন কথা বলবে না।
11. ভুল তথ্য তৈরি করবে না।
12. ছবির প্রতিটি গুরুত্বপূর্ণ অংশ বাংলায় বুঝিয়ে দেবে।
`;

// ================================
// IMAGE CACHE
// ================================

const imageCache = new Map();
const CACHE_DURATION = 6 * 60 * 60 * 1000;

const imageSearchRequests = new Map();

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getRetryDelay(response, attempt) {
  const retryAfter = response?.headers?.get('retry-after');

  if (retryAfter) {
    const seconds = Number(retryAfter);

    if (Number.isFinite(seconds)) {
      return Math.min(seconds * 1000, 8000);
    }

    const date = Date.parse(retryAfter);

    if (!Number.isNaN(date)) {
      return Math.min(Math.max(date - Date.now(), 1000), 8000);
    }
  }

  return Math.min(1200 * (2 ** attempt), 6000);
}

// ================================
// HEALTH CHECK
// ================================

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!',
    features: [
      'AI Chat',
      'Chat History',
      'Image Understanding',
      'Smart Math Solver',
      'Educational Image Search',
      'Wikimedia Image Search',
      'Image Search Cache',
      'Gemini Auto Retry',
      'Wikimedia Auto Retry',
      'Bangla Study Assistant'
    ]
  });
});

// ================================
// FALLBACK IMAGE QUERY
// ================================

function getFallbackImageQuery(message) {
  const text = message.toLowerCase();

  const topics = [
    {
      pattern: /heart|হৃদপিণ্ড|হৃদযন্ত্র/,
      query: 'human heart anatomy labeled educational diagram'
    },
    {
      pattern: /brain|মস্তিষ্ক/,
      query: 'human brain anatomy labeled educational diagram'
    },
    {
      pattern: /lung|ফুসফুস/,
      query: 'human lungs anatomy educational diagram'
    },
    {
      pattern: /eye|চোখ/,
      query: 'human eye anatomy labeled educational diagram'
    },
    {
      pattern: /cell|কোষ/,
      query: 'animal cell labeled educational diagram'
    },
    {
      pattern: /atom|পরমাণু/,
      query: 'atomic structure educational diagram'
    },
    {
      pattern: /solar system|সৌরজগৎ/,
      query: 'solar system planets educational diagram'
    },
    {
      pattern: /plant|উদ্ভিদ|গাছ/,
      query: 'plant anatomy labeled educational diagram'
    },
    {
      pattern: /water cycle|পানিচক্র|জলচক্র/,
      query: 'water cycle educational diagram'
    },
    {
      pattern: /electric circuit|বর্তনী|বৈদ্যুতিক সার্কিট/,
      query: 'basic electric circuit educational diagram'
    },
    {
      pattern: /photosynthesis|সালোকসংশ্লেষ/,
      query: 'photosynthesis educational diagram'
    },
    {
      pattern: /digestive system|পরিপাকতন্ত্র/,
      query: 'human digestive system labeled educational diagram'
    }
  ];

  for (const topic of topics) {
    if (topic.pattern.test(text)) {
      return topic.query;
    }
  }

  return message;
}

// ================================
// CHECK IMAGE REQUEST
// ================================

function wantsEducationalImage(message) {
  return /ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|চিত্রসহ|অঙ্গসংস্থান|illustration|diagram|image|picture|chart|দেখতে চাই|দেখাও/i
    .test(message);
}

// ================================
// WIKIMEDIA IMAGE SEARCH
// ================================

async function searchEducationalImages(query) {
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return [];
  }

  // Check cache
  const cached = imageCache.get(normalizedQuery);

  if (cached && Date.now() - cached.time < CACHE_DURATION) {
    console.log('Image Cache Hit:', normalizedQuery);
    return cached.images;
  }

  // Avoid duplicate simultaneous requests
  if (imageSearchRequests.has(normalizedQuery)) {
    return imageSearchRequests.get(normalizedQuery);
  }

  const searchPromise = (async () => {
    try {
      const params = new URLSearchParams({
        action: 'query',
        generator: 'search',
        gsrsearch: `filetype:bitmap ${query}`,
        gsrnamespace: '6',
        gsrlimit: '5',
        prop: 'imageinfo',
        iiprop: 'url|mime',
        iiurlwidth: '1000',
        format: 'json'
      });

      const url =
        `https://commons.wikimedia.org/w/api.php?${params}`;

      let response;
      let data;

      // Retry Wikimedia errors
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          response = await fetch(url, {
            signal: AbortSignal.timeout(20000),
            headers: {
              'User-Agent': 'AIStudyAssistant/1.1 (educational image search)'
            }
          });

          if (response.ok) {
            data = await response.json();
            break;
          }

          const status = response.status;

          console.error(
            `Wikimedia Error: HTTP ${status}, Attempt ${attempt + 1}`
          );

          if (
            status !== 429 &&
            status !== 500 &&
            status !== 502 &&
            status !== 503 &&
            status !== 504
          ) {
            break;
          }

          if (attempt < 2) {
            await sleep(getRetryDelay(response, attempt));
          }
        } catch (error) {
          console.error('Wikimedia Request Error:', error.message);

          if (attempt < 2) {
            await sleep(1200 * (attempt + 1));
          }
        }
      }

      if (!data) {
        console.log('Wikimedia Search Failed:', query);
        return [];
      }

      const pages = Object.values(data.query?.pages || {});

      const images = pages
        .filter(page => {
          const info = page.imageinfo?.[0];

          return info &&
            info.mime?.startsWith('image/') &&
            (info.thumburl || info.url);
        })
        .map(page => ({
          url: page.imageinfo[0].thumburl ||
            page.imageinfo[0].url,
          title: page.title.replace('File:', ''),
          description: '',
          license: '',
          source: 'Wikimedia Commons',
          sourceUrl: page.imageinfo[0].descriptionurl || ''
        }));

      console.log('Wikimedia Images Found:', images.length);

      // Cache successful results
      if (images.length > 0) {
        imageCache.set(normalizedQuery, {
          images,
          time: Date.now()
        });
      }

      return images;

    } catch (error) {
      console.error('Image Search Error:', error.message);
      return [];
    } finally {
      imageSearchRequests.delete(normalizedQuery);
    }
  })();

  imageSearchRequests.set(normalizedQuery, searchPromise);

  return searchPromise;
}

// ================================
// GEMINI REQUEST WITH AUTO RETRY
// ================================

async function requestGemini(contents) {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

  let lastError = 'AI is currently unavailable';

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      console.log(`Gemini Attempt: ${attempt + 1}`);

      const response = await fetch(url, {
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
        signal: AbortSignal.timeout(45000)
      });

      const data = await response.json();

      if (response.ok) {
        const reply = data?.candidates?.[0]?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();

        if (reply) {
          return {
            success: true,
            reply
          };
        }

        lastError = 'AI returned an empty response';
      } else {
        lastError = data.error?.message ||
          `Gemini HTTP ${response.status}`;

        console.error('Gemini API Error:', {
          status: response.status,
          message: lastError
        });

        const retryable = [
          429, 500, 502, 503, 504
        ].includes(response.status);

        if (!retryable) {
          break;
        }

        if (attempt < 2) {
          await sleep(getRetryDelay(response, attempt));
        }
      }

    } catch (error) {
      lastError = error.message;

      console.error('Gemini Request Error:', lastError);

      if (attempt < 2) {
        await sleep(1200 * (attempt + 1));
      }
    }
  }

  return {
    success: false,
    error: lastError
  };
}

// ================================
// AI CHAT API
// ================================

app.post('/api/ai-chat', async (req, res) => {
  try {
    const {
      userMessage,
      history,
      imageBase64,
      mimeType
    } = req.body;

    if (
      (!userMessage || typeof userMessage !== 'string') &&
      !imageBase64
    ) {
      return res.status(400).json({
        error: 'Message or image is required'
      });
    }

    const message = (userMessage || '').trim() ||
      'এই ছবিটি বিশ্লেষণ করে বাংলায় বুঝিয়ে দাও।';

    // Prepare history
    const contents = [];

    if (Array.isArray(history)) {
      for (const item of history.slice(-16)) {
        if (
          (item.role === 'user' || item.role === 'model') &&
          typeof item.text === 'string' &&
          item.text.trim()
        ) {
          contents.push({
            role: item.role,
            parts: [{ text: item.text }]
          });
        }
      }
    }

    // Prepare current message
    const currentParts = [{ text: message }];

    if (imageBase64) {
      const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ];

      if (!allowedTypes.includes(mimeType)) {
        return res.status(400).json({
          error: 'Unsupported image format'
        });
      }

      currentParts.push({
        inlineData: {
          mimeType,
          data: imageBase64
        }
      });
    }

    contents.push({
      role: 'user',
      parts: currentParts
    });

    // Determine image search independently
    let imageSearchQuery = null;
    let images = [];

    const wantsImage = wantsEducationalImage(message);

    if (wantsImage) {
      imageSearchQuery = getFallbackImageQuery(message);
    }

    // Gemini is optional for independent image search
    let aiResult = {
      success: false,
      error: 'Gemini API Key is missing'
    };

    if (GEMINI_API_KEY) {
      aiResult = await requestGemini(contents);
    }

    let reply = '';

    if (aiResult.success) {
      reply = aiResult.reply;

      // Extract AI image search marker
      const imageMarker = reply.match(
        /\[\[IMAGE_SEARCH:\s*([\s\S]*?)\]\]/i
      );

      if (imageMarker) {
        imageSearchQuery = imageMarker[1].trim() ||
          imageSearchQuery;

        reply = reply.replace(imageMarker[0], '').trim();
      }

      // Fallback image search
      if (!imageSearchQuery && wantsImage) {
        imageSearchQuery = getFallbackImageQuery(message);
      }

    } else {
      console.error('Gemini Unavailable:', aiResult.error);

      if (wantsImage) {
        reply =
          'তোমার অনুরোধ অনুযায়ী শিক্ষামূলক ছবি খোঁজা হচ্ছে। নিচে পাওয়া ছবিগুলো দেখো। AI ব্যাখ্যা সেবা এই মুহূর্তে সাময়িকভাবে ব্যস্ত।';
      } else {
        reply =
          'দুঃখিত! AI সার্ভার বর্তমানে ব্যস্ত। কিছুক্ষণ পর আবার প্রশ্ন করো।';
      }
    }

    // Search images even if Gemini fails
    if (imageSearchQuery) {
      images = await searchEducationalImages(
        imageSearchQuery
      );
    }

    // Final logs
    console.log('========== AI CHAT ==========');
    console.log('AI Success:', aiResult.success);
    console.log('Image Query:', imageSearchQuery);
    console.log('Images Found:', images.length);
    console.log('=============================');

    // Flutter-compatible response
    return res.json({
      reply,
      images,
      imageSearchQuery,
      aiStatus: aiResult.success ? 'success' : 'unavailable'
    });

  } catch (error) {
    console.error('Backend Error:', error);

    return res.status(
      error.name === 'TimeoutError' ? 504 : 500
    ).json({
      error: error.name === 'TimeoutError'
        ? 'AI request timed out'
        : 'Internal server error'
    });
  }
});

// ================================
// START SERVER
// ================================

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
});

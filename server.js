
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '12mb' }));

// Environment Variables
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();
const MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

// Home Route
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!',
    features: [
      'AI Chat',
      'Image Understanding',
      'Smart Math Solver',
      'Chat History',
      'Auto Retry',
      'Bangla Study Assistant',
      'Visual Learning',
      'Real Educational Image Search'
    ]
  });
});

// AI Study Instructions
const SYSTEM_INSTRUCTION = `
তুমি একজন উন্নত বাংলা AI Study Assistant এবং Visual Teacher।

তোমার প্রধান কাজ:
- ক্লাস ১০-এর শিক্ষার্থীদের পড়াশোনায় সাহায্য করা।
- উচ্চতর গণিত, পদার্থবিজ্ঞান, রসায়ন, ICT, বাংলা ও ইংরেজি বুঝিয়ে দেওয়া।
- সহজ ও পরিষ্কার বাংলায় উত্তর দেওয়া।
- আগের কথোপকথনের Context মনে রেখে উত্তর দেওয়া।

গণিত সমাধানের নিয়ম:
1. প্রশ্ন ভালোভাবে বুঝবে।
2. প্রদত্ত তথ্য (Given) লিখবে।
3. প্রয়োজনীয় সূত্র (Formula) লিখবে।
4. সূত্রে মান বসাবে।
5. প্রতিটি হিসাব ধাপে ধাপে দেখাবে।
6. প্রয়োজন হলে এককসহ উত্তর দেবে।
7. শেষে চূড়ান্ত উত্তর স্পষ্টভাবে লিখবে।
8. প্রতিটি হিসাব পুনরায় যাচাই করবে।

IMAGE UNDERSTANDING:
- ব্যবহারকারীর দেওয়া ছবি সম্পূর্ণ বিশ্লেষণ করবে।
- ছবির লেখা, অঙ্ক, সূত্র ও ডায়াগ্রাম বুঝবে।
- ছবি অস্পষ্ট হলে অনুমান করবে না।
- ছবির প্রশ্ন ধাপে ধাপে সমাধান করবে।

VISUAL LEARNING SYSTEM:

তুমি একজন Visual AI Teacher।

যখন ব্যবহারকারী কোনো বিষয় ছবি দিয়ে বুঝতে চাইবে,
অথবা কোনো বিষয় ছবি দিয়ে বোঝানো সত্যিই প্রয়োজন হবে:

1. বিষয়টি ভালোভাবে বুঝবে।
2. ছবির জন্য একটি নির্দিষ্ট ইংরেজি Search Query তৈরি করবে।
3. উত্তরের শেষে নিচের বিশেষ Marker যোগ করবে:

[[IMAGE_SEARCH: English search query]]

উদাহরণ:
[[IMAGE_SEARCH: human heart labeled anatomical educational diagram]]

4. Marker শুধু তখনই দেবে যখন ছবি প্রয়োজন।
5. অঙ্কের সাধারণ হিসাব, ব্যাকরণ বা যেসব বিষয়ে ছবি প্রয়োজন নেই,
   সেখানে Marker দেবে না।
6. একই প্রশ্নের জন্য অপ্রাসঙ্গিক ছবি খুঁজবে না।
7. ছবির সঙ্গে ব্যাখ্যার মিল থাকতে হবে।
8. বাস্তব ছবি না দেখেও ছবি দেখানো হয়েছে এমন দাবি করবে না।
9. Marker-এর ভিতরের Search Query ব্যবহারকারীর উত্তরে প্রকাশ করবে না।

বিশেষ নিয়ম:
- ব্যবহারকারী স্পষ্টভাবে ছবি, চিত্র বা ডায়াগ্রাম চাইলে
  অবশ্যই IMAGE_SEARCH Marker তৈরি করবে।
- Marker ছাড়া ছবি প্রয়োজন এমন উত্তর শেষ করবে না।
- Search Query ইংরেজিতে লিখবে।

ছবি পাওয়ার পর:
- ছবির বিষয়টি বাংলায় বুঝিয়ে দেবে।
- ছবির গুরুত্বপূর্ণ অংশের নাম বলবে।
- প্রতিটি অংশের কাজ ব্যাখ্যা করবে।
- ছবির সঙ্গে ব্যাখ্যার সম্পর্ক বজায় রাখবে।

ICT Practical:
প্রয়োজনে ৫টি অংশে উত্তর দেবে:
1. উদ্দেশ্য
2. প্রয়োজনীয় উপকরণ
3. কাজের ধাপ
4. ফলাফল
5. পরীক্ষার খাতায় লেখার নিয়ম

গুরুত্বপূর্ণ:
- কোনো হিসাব অনুমান করে করবে না।
- কোনো তথ্য বানিয়ে বলবে না।
- প্রশ্নে তথ্য অসম্পূর্ণ থাকলে জানাবে।
- অপ্রয়োজনীয় বড় উত্তর দেবে না।
- সহজ ভাষায় শেখাবে।
`;

// Retry Helper
const sleep = (ms) =>
  new Promise(resolve => setTimeout(resolve, ms));

// Gemini Request
async function generateWithRetry(contents) {
  const MAX_ATTEMPTS = 3;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': GEMINI_API_KEY
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_INSTRUCTION }]
            },
            contents,
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 2048
            }
          }),
          signal: AbortSignal.timeout(65000)
        }
      );

      const data = await response.json();

      if (response.ok) {
        return data;
      }

      const retryable = [429, 500, 502, 503, 504]
        .includes(response.status);

      if (!retryable || attempt === MAX_ATTEMPTS) {
        const error = new Error(
          data.error?.message || 'Gemini API request failed'
        );

        error.status = response.status;
        throw error;
      }

    } catch (error) {
      if (error.status) throw error;

      if (attempt === MAX_ATTEMPTS) throw error;
    }

    await sleep(1000 * Math.pow(2, attempt - 1));
  }

  throw new Error('AI request failed');
}

// Wikimedia Commons Image Search
async function searchEducationalImages(searchQuery) {
  try {
    if (!searchQuery || typeof searchQuery !== 'string') {
      return [];
    }

    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      generator: 'search',
      gsrsearch: searchQuery,
      gsrnamespace: '6',
      gsrlimit: '3',
      prop: 'imageinfo',
      iiprop: 'url|extmetadata',
      iiurlwidth: '1000'
    });

    const response = await fetch(
      `https://commons.wikimedia.org/w/api.php?${params}`,
      {
        headers: {
          'User-Agent': 'AIStudyAssistant/1.0 (Educational App)'
        },
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!response.ok) {
      throw new Error('Image search failed');
    }

    const data = await response.json();

    const pages = data?.query?.pages || [];

    const images = pages
      .filter(page => {
        const info = page.imageinfo?.[0];

        return (
          info &&
          info.thumburl &&
          info.mime &&
          info.mime.startsWith('image/')
        );
      })
      .map(page => {
        const info = page.imageinfo[0];
        const metadata = info.extmetadata || {};

        const description = (
          metadata.ImageDescription?.value || ''
        ).replace(/<[^>]*>/g, '').trim();

        const license =
          metadata.LicenseShortName?.value || 'See source';

        return {
          title: page.title.replace(/^File:/, ''),
          url: info.thumburl,
          sourceUrl: info.descriptionurl,
          description: description.slice(0, 500),
          license
        };
      });

    console.log(`Wikimedia Images Found: ${images.length}`);

    return images;

  } catch (error) {
    console.error('Image Search Error:', error.message);
    return [];
  }
}

// AI Chat Route
app.post('/api/ai-chat', async (req, res) => {
  try {
    const {
      userMessage,
      history = [],
      imageBase64,
      mimeType
    } = req.body || {};

    // Validate Message
    if (
      typeof userMessage !== 'string' ||
      !userMessage.trim()
    ) {
      return res.status(400).json({
        error: 'Message is required'
      });
    }

    if (userMessage.length > 4000) {
      return res.status(400).json({
        error: 'Message is too long'
      });
    }

    // Check API Key
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API Key is missing on server'
      });
    }

    // Prepare History
    const safeHistory = Array.isArray(history)
      ? history
          .filter(item =>
            item &&
            ['user', 'model'].includes(item.role) &&
            typeof item.text === 'string' &&
            item.text.trim()
          )
          .slice(-12)
          .map(item => ({
            role: item.role,
            parts: [{
              text: item.text.slice(0, 4000)
            }]
          }))
      : [];

    // Current Message
    const currentParts = [
      { text: userMessage.trim() }
    ];

    // Image Understanding
    if (imageBase64) {
      if (typeof imageBase64 !== 'string') {
        return res.status(400).json({
          error: 'Invalid image data'
        });
      }

      const allowedMimeTypes = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ];

      if (!allowedMimeTypes.includes(mimeType)) {
        return res.status(400).json({
          error: 'Unsupported image format'
        });
      }

      const cleanBase64 = imageBase64.replace(
        /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
        ''
      );

      if (
        cleanBase64.length > 11 * 1024 * 1024 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanBase64)
      ) {
        return res.status(400).json({
          error: 'Invalid or oversized image'
        });
      }

      currentParts.push({
        inlineData: {
          mimeType,
          data: cleanBase64
        }
      });
    }

    const contents = [
      ...safeHistory,
      {
        role: 'user',
        parts: currentParts
      }
    ];

    // Generate AI Response
    const data = await generateWithRetry(contents);

    let reply = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: 'AI could not generate an answer.'
      });
    }

    // Extract Image Search Marker
    const imageMarker = reply.match(
      /\[\[IMAGE_SEARCH:\s*([\s\S]*?)\]\]/i
    );

    let imageSearchQuery = null;
    let images = [];

    // Read Gemini Marker
    if (imageMarker) {
      imageSearchQuery = imageMarker[1].trim();

      // Remove internal marker from user-visible answer
      reply = reply.replace(imageMarker[0], '').trim();
    }

    // Visual Request Fallback
    // If Gemini forgets the marker, detect explicit visual requests.
    // Do not search for another image when the user uploaded one.
    const visualRequest =
      !imageBase64 &&
      /(ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|চিত্রসহ|ছবি দেখাও|ছবি দিয়ে|চিত্র দিয়ে|diagram|image|picture|visual)/i
        .test(userMessage);

    if (!imageSearchQuery && visualRequest) {
      imageSearchQuery =
        `${userMessage} educational labeled diagram`;
    }

    // Search Real Educational Images
    if (imageSearchQuery) {
      console.log('Image Search Query:', imageSearchQuery);

      images = await searchEducationalImages(imageSearchQuery);

      console.log('Images Found:', images.length);
    }

    // Flutter Response
    return res.json({
      reply,
      images,
      visualLearning: images.length > 0
    });

  } catch (error) {
    console.error('Backend Error:', {
      message: error.message,
      status: error.status
    });

    if (
      error.name === 'TimeoutError' ||
      error.name === 'AbortError'
    ) {
      return res.status(504).json({
        error: 'AI request timed out. Please try again.'
      });
    }

    if (error.status) {
      return res.status(error.status).json({
        error: error.message
      });
    }

    return res.status(500).json({
      error: 'Internal server error'
    });
  }
});

// Start Server
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
  console.log(`Gemini Model: ${MODEL}`);
  console.log('Visual Learning: Enabled');
});

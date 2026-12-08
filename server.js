
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '12mb' }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = 'gemini-3.5-flash-lite';

// AI System Instructions
const SYSTEM_PROMPT = `
তুমি একজন বন্ধুত্বপূর্ণ বাংলা AI Study Assistant।

তুমি শিক্ষার্থীদের গণিত, পদার্থবিজ্ঞান, রসায়ন, জীববিজ্ঞান,
ICT এবং অন্যান্য বিষয়ে সহজ বাংলায় বুঝিয়ে দেবে।

নিয়ম:
1. সব উত্তর সহজ, পরিষ্কার বাংলায় দেবে।
2. গণিতের সমাধান ধাপে ধাপে করবে।
3. প্রয়োজন হলে সূত্র ও উদাহরণ দেবে।
4. শিক্ষার্থীর পাঠানো ছবি মনোযোগ দিয়ে বিশ্লেষণ করবে।
5. কোনো ছবি বা ডায়াগ্রাম চাইলে শুধু বর্ণনা দিয়ে শেষ করবে না।
6. ডায়াগ্রাম, ছবি, চার্ট বা শিক্ষামূলক Illustration
   চাইলে উত্তরের শেষে অবশ্যই এই Format-এ লিখবে:

[[IMAGE_SEARCH: human heart anatomy labeled diagram]]

7. IMAGE_SEARCH-এর ভিতরে ছবির বিষয় ইংরেজিতে লিখবে।
8. Marker ছাড়া অন্য কোনো জায়গায় IMAGE_SEARCH লিখবে না।
9. বাস্তবে ছবি দেখানো হয়েছে এমন দাবি করবে না।
10. ভুল তথ্য তৈরি করবে না।
`;

// Health Check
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
      'Bangla Study Assistant'
    ]
  });
});

// Wikimedia Commons Image Search
async function searchEducationalImages(query) {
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
      format: 'json',
      origin: '*'
    });

    const response = await fetch(
      `https://commons.wikimedia.org/w/api.php?${params}`,
      {
        signal: AbortSignal.timeout(20000),
        headers: {
          'User-Agent': 'AIStudyAssistant/1.0'
        }
      }
    );

    if (!response.ok) {
      throw new Error(`Wikimedia HTTP ${response.status}`);
    }

    const data = await response.json();
    const pages = Object.values(data.query?.pages || {});

    return pages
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
        source: 'Wikimedia Commons'
      }));

  } catch (error) {
    console.error('Image Search Error:', error.message);
    return [];
  }
}

// Fallback Image Search
function getFallbackImageQuery(message) {
  const text = message.toLowerCase();

  if (/heart|হৃদপিণ্ড|হৃদযন্ত্র/.test(text)) {
    return 'human heart anatomy labeled diagram';
  }

  if (/brain|মস্তিষ্ক/.test(text)) {
    return 'human brain anatomy labeled diagram';
  }

  if (/lung|ফুসফুস/.test(text)) {
    return 'human lungs anatomy diagram';
  }

  if (/eye|চোখ/.test(text)) {
    return 'human eye anatomy labeled diagram';
  }

  return message;
}

// AI Chat API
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

    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API Key is missing on server'
      });
    }

    const message = (userMessage || '').trim() ||
      'এই ছবিটি বিশ্লেষণ করে বাংলায় বুঝিয়ে দাও।';

    // Previous Chat History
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

    // Current User Message
    const currentParts = [{ text: message }];

    // Attach User Image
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
          mimeType: mimeType,
          data: imageBase64
        }
      });
    }

    contents.push({
      role: 'user',
      parts: currentParts
    });

    // Gemini Request
    const apiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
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
      }
    );

    const data = await apiResponse.json();

    if (!apiResponse.ok) {
      console.error('Gemini API Error:', data);

      return res.status(apiResponse.status).json({
        error: data.error?.message ||
          'Gemini API request failed'
      });
    }

    let reply = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: 'AI did not return a text response'
      });
    }

    // Extract Image Search Marker
    const imageMarker = reply.match(
      /\[\[IMAGE_SEARCH:\s*([\s\S]*?)\]\]/i
    );

    let imageSearchQuery = null;
    let images = [];

    if (imageMarker) {
      imageSearchQuery = imageMarker[1].trim();

      // Remove internal marker from AI reply
      reply = reply.replace(imageMarker[0], '').trim();
    }

    // Fallback for image-related questions
    const wantsImage =
      /ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|চিত্রসহ|diagram|image|picture/i
        .test(message);

    if (!imageSearchQuery && wantsImage) {
      imageSearchQuery = getFallbackImageQuery(message);
    }

    // Search Real Educational Images
    if (imageSearchQuery) {
      images = await searchEducationalImages(
        imageSearchQuery
      );
    }

    console.log('AI Chat Successful');
    console.log('Image Query:', imageSearchQuery);
    console.log('Images Found:', images.length);

    // Final Response
    return res.json({
      reply,
      images,
      imageSearchQuery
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

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
});

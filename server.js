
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

    // Detect Visual Requests
    const visualRequest =
      !imageBase64 &&
      /(ছবি|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|চিত্রসহ|ছবি দেখাও|ছবি দিয়ে|চিত্র দিয়ে|diagram|image|picture|visual)/i
        .test(userMessage);

    // Build Search Queries
    if (!imageBase64 && (imageSearchQuery || visualRequest)) {
      const searchQueries = buildImageSearchQueries(
        userMessage,
        imageSearchQuery || ''
      );

      console.log('Image Search Queries:', searchQueries);

      // Search Real Educational Images
      images = await searchEducationalImages(searchQueries);

      console.log('Final Images Found:', images.length);

      // Never claim an image was displayed if search failed
      if (images.length === 0) {
        reply +=
          '\n\nদুঃখিত, এই মুহূর্তে নির্ভরযোগ্য উৎস থেকে উপযুক্ত ছবিটি খুঁজে পাওয়া যায়নি। তাই কোনো ছবি দেখানো সম্ভব হচ্ছে না।';
      }
    }

    // Flutter Response

const express = require('express');
const router = express.Router();
const { requireArtist } = require('../middleware/auth');
const storage = require('../utils/storage');

// POST /api/uploads/presign   (creator)   { kind: 'audio'|'video'|'cover', contentType, sizeBytes }
// Returns a 15-minute signed link. The creator's browser PUTs the file straight into storage
// (big files never pass through our server), then calls POST /api/tracks with the returned key.
router.post('/presign', requireArtist, async (req, res) => {
  try {
    if (!storage.isConfigured()) {
      return res.status(503).json({ error: 'Uploads are not switched on yet', code: 'STORAGE_NOT_CONFIGURED' });
    }
    const { kind, contentType, sizeBytes } = req.body || {};
    const err = storage.validateUpload(kind, contentType, sizeBytes);
    if (err) return res.status(400).json({ error: err });

    const link = await storage.createUploadLink({
      artistId: req.artist.artistId,
      kind,
      contentType,
      sizeBytes,
    });
    res.json(link);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create upload link' });
  }
});

module.exports = router;

import mongoose from 'mongoose';

// Why the CAM took the photo. Only 'trigger' photos can pair with a tripped event and send the alarm email.
export const PHOTO_REASONS = ['trigger', 'boot', 'manual'];
export const EMAIL_STATUSES = ['pending', 'sent', 'failed', 'skipped', 'limited', 'none'];
export const DRIVE_STATUSES = ['pending', 'sent', 'failed', 'skipped'];

export const RECOGNITION_STATUSES = ['pending', 'done', 'failed'];

// One detected object. The box is in fractions (0 to 1) of the image, so it fits the photo at any display size.
const objectSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    score: { type: Number, required: true },
    box: { x: Number, y: Number, w: Number, h: Number },
  },
  { _id: false }
);

const photoSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
    deviceId: { type: String, required: true },
    filename: { type: String, required: true, unique: true },
    size: { type: Number, required: true },
    reason: { type: String, enum: PHOTO_REASONS, default: 'trigger' },
    // Result of the server-sent alert email. `at` is when a rate-limit slot was claimed.
    email: {
      status: { type: String, enum: EMAIL_STATUSES, default: null },
      error: { type: String, default: null },
      at: { type: Date, default: null },
    },
    // Result of the background copy to Google Drive (Apps Script).
    drive: {
      status: { type: String, enum: DRIVE_STATUSES, default: 'pending' },
      error: { type: String, default: null },
      at: { type: Date, default: null },
    },
    // Result of local object detection. status null = never analysed (older photos, or recognition off).
    recognition: {
      status: { type: String, enum: RECOGNITION_STATUSES, default: null },
      objects: { type: [objectSchema], default: [] },
      labels: { type: [String], default: [] }, // distinct labels worth showing, best first
      width: { type: Number, default: null },
      height: { type: Number, default: null },
      model: { type: String, default: null },
      ms: { type: Number, default: null },
      error: { type: String, default: null },
      at: { type: Date, default: null },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

photoSchema.index({ "email.at": 1 }, { sparse: true }); // alert rate limit
photoSchema.index({ eventId: 1, createdAt: -1 }); // the timeline's "unpaired photos, newest first" query

export const Photo =mongoose.model('Photo', photoSchema);

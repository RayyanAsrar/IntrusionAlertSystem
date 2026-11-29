import mongoose from 'mongoose';

// Why the CAM took the photo. Only 'trigger' photos can pair with a tripped event and send the alarm email.
export const PHOTO_REASONS = ['trigger', 'boot', 'manual'];
export const EMAIL_STATUSES = ['pending', 'sent', 'failed', 'skipped', 'limited', 'none'];
export const DRIVE_STATUSES = ['pending', 'sent', 'failed', 'skipped'];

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
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

photoSchema.index({ "email.at": 1 }, { sparse: true }); // alert rate limit
photoSchema.index({ eventId: 1, createdAt: -1 }); // the timeline's "unpaired photos, newest first" query

export const Photo =mongoose.model('Photo', photoSchema);

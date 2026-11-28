import mongoose from 'mongoose';

// Why the CAM took the photo. Only 'trigger' photos can pair with a tripped event and send the alarm email.
export const PHOTO_REASONS = ['trigger', 'boot', 'manual'];
export const DRIVE_STATUSES = ['pending', 'sent', 'failed', 'skipped'];

const photoSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
    deviceId: { type: String, required: true },
    filename: { type: String, required: true, unique: true },
    size: { type: Number, required: true },
    reason: { type: String, enum: PHOTO_REASONS, default: 'trigger' },
    // Result of the background copy to Google Drive (Apps Script).
    drive: {
      status: { type: String, enum: DRIVE_STATUSES, default: 'pending' },
      error: { type: String, default: null },
      at: { type: Date, default: null },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

photoSchema.index({ eventId: 1, createdAt: -1 }); // the timeline's "unpaired photos, newest first" query

export const Photo =mongoose.model('Photo', photoSchema);

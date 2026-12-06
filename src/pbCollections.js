import { pb } from './pocketbaseClient';

export function getSingleFileUrl(record, fieldName = 'image') {
  const val = record?.[fieldName];
  const filename = Array.isArray(val) ? val[0] : val;
  return filename ? pb.files.getURL(record, filename) : '';
}
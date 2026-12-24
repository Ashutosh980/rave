const fs = require('fs');

/** "bytes=<start>-<end>", "bytes=<start>-" or "bytes=-<suffixLength>". */
const SINGLE_RANGE = /^bytes=(\d*)-(\d*)$/;

/**
 * Parses an HTTP Range header (RFC 9110 §14) for a file of fileSize bytes.
 *
 * Returns:
 *  - null: no usable Range header; send the whole file with 200. Covers a
 *    missing header, other units, malformed values and multiple ranges,
 *    all of which a server may ignore.
 *  - { unsatisfiable: true }: valid but entirely past the end; send 416.
 *  - { start, end }: the inclusive byte range to send with 206.
 *
 * @param {string|undefined} rangeHeader
 * @param {number} fileSize
 */
function parseRangeHeader(rangeHeader, fileSize) {
  if (!rangeHeader) return null;

  const match = SINGLE_RANGE.exec(rangeHeader.trim());
  if (!match) return null;

  const [, startText, endText] = match;

  // Suffix range: the last N bytes.
  if (startText === '') {
    if (endText === '') return null; // "bytes=-"
    const suffixLength = Number(endText);
    if (suffixLength === 0 || fileSize === 0) return { unsatisfiable: true };
    return { start: Math.max(0, fileSize - suffixLength), end: fileSize - 1 };
  }

  const start = Number(startText);
  // A given end before the start makes the header invalid: ignore it.
  if (endText !== '' && Number(endText) < start) return null;

  if (start >= fileSize) return { unsatisfiable: true };
  const end = endText === '' ? fileSize - 1 : Math.min(Number(endText), fileSize - 1);
  return { start, end };
}

/**
 * Pipes a file read to the response. If the read fails (for example the
 * file was deleted mid-stream) the error is logged and the connection
 * closed, instead of crashing the process.
 */
function pipeFile(res, filePath, options) {
  const stream = fs.createReadStream(filePath, options);
  stream.on('error', (err) => {
    console.error(`Failed to stream ${filePath}:`, err.message);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end();
    } else {
      res.destroy(err);
    }
  });
  res.on('close', () => stream.destroy()); // client went away
  stream.pipe(res);
}

/**
 * Streams a file slice with 206 Partial Content headers.
 * @param {import('express').Response} res
 * @param {string} filePath
 * @param {{ start: number, end: number }} range
 * @param {number} fileSize
 * @param {string} contentType
 */
function streamRange(res, filePath, range, fileSize, contentType) {
  const { start, end } = range;

  res.status(206);
  res.set({
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    'Content-Type': contentType,
  });

  pipeFile(res, filePath, { start, end });
}

/** 416 Range Not Satisfiable, telling the client the real size. */
function sendUnsatisfiable(res, fileSize) {
  res.status(416);
  res.set({
    'Content-Range': `bytes */${fileSize}`,
    'Accept-Ranges': 'bytes',
  });
  res.end();
}

module.exports = { parseRangeHeader, streamRange, sendUnsatisfiable, pipeFile };

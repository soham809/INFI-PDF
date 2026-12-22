/**
 * ISO 32000-2 (PDF 2.0) Standard Security Handler AES-256 (/V 5 /R 6) PDF Encryptor
 * 100% client-side using Web Crypto API (crypto.subtle) and window.PDFLib.
 */
(function (global) {
  "use strict";

  const EMPTY_BYTES = new Uint8Array(0);
  const ZERO_IV_16 = new Uint8Array(16);

  function randomBytes(length) {
    const buf = new Uint8Array(length);
    global.crypto.getRandomValues(buf);
    return buf;
  }

  function bytesToHex(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, "0");
    }
    return hex.toUpperCase();
  }

  function concatBytes() {
    let total = 0;
    for (let i = 0; i < arguments.length; i++) {
      total += arguments[i].length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < arguments.length; i++) {
      out.set(arguments[i], offset);
      offset += arguments[i].length;
    }
    return out;
  }

  /**
   * Generate a cryptographically random 256-bit owner password (64 hex chars).
   */
  function generateRandomOwnerPassword() {
    return bytesToHex(randomBytes(32)).toLowerCase();
  }

  /**
   * Prepare password bytes per ISO 32000-2 section 7.6.4.3.3 (SASLprep / UTF-8, max 127 bytes).
   */
  function preparePasswordBytes(password) {
    const str = String(password == null ? "" : password)
      // RFC 4013 C.1.2 non-ASCII spaces -> ASCII space
      .replace(/[\u00A0\u1680\u2000-\u200B\u202F\u205F\u3000]/g, " ")
      // RFC 4013 B.1 commonly mapped to nothing
      .replace(/[\u00AD\u034F\u1806\u180B-\u180D\u200B-\u200D\u2060\uFE00-\uFE0F\uFEFF]/g, "")
      .normalize("NFKC");
    const utf8 = new TextEncoder().encode(str);
    return utf8.length > 127 ? utf8.slice(0, 127) : utf8;
  }

  async function digest(algo, data) {
    const buf = await global.crypto.subtle.digest(algo, data);
    return new Uint8Array(buf);
  }

  /**
   * AES-CBC encryption with no padding (for inputs whose length is a multiple of 16 bytes).
   * Web Crypto AES-CBC always appends a 16-byte PKCS#7 padding block, so slicing to
   * plaintext.length yields the exact unpadded AES-CBC ciphertext.
   */
  async function aesCbcNoPad(keyBytes, ivBytes, plaintext) {
    const cryptoKey = await global.crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "AES-CBC" },
      false,
      ["encrypt"]
    );
    const encrypted = await global.crypto.subtle.encrypt(
      { name: "AES-CBC", iv: ivBytes },
      cryptoKey,
      plaintext
    );
    return new Uint8Array(encrypted, 0, plaintext.length);
  }

  /**
   * ISO 32000-2 Algorithm 2.B: Computing a hash for Revision 6.
   */
  async function computeHash2B(passwordBytes, salt8, userKey48) {
    let K = await digest("SHA-256", concatBytes(passwordBytes, salt8, userKey48));
    let round = 0;

    while (true) {
      const unitLen = passwordBytes.length + K.length + userKey48.length;
      const K1 = new Uint8Array(unitLen * 64);
      let pos = 0;
      for (let i = 0; i < 64; i++) {
        K1.set(passwordBytes, pos);
        pos += passwordBytes.length;
        K1.set(K, pos);
        pos += K.length;
        if (userKey48.length > 0) {
          K1.set(userKey48, pos);
          pos += userKey48.length;
        }
      }

      const E = await aesCbcNoPad(K.subarray(0, 16), K.subarray(16, 32), K1);

      // First 16 bytes of E interpreted as a big-endian unsigned integer mod 3.
      // Since 256 === 1 (mod 3), the sum of bytes mod 3 is mathematically identical.
      let sum = 0;
      for (let i = 0; i < 16; i++) {
        sum += E[i];
      }
      const rem = sum % 3;
      if (rem === 0) {
        K = await digest("SHA-256", E);
      } else if (rem === 1) {
        K = await digest("SHA-384", E);
      } else {
        K = await digest("SHA-512", E);
      }

      round++;
      if (round >= 64 && E[E.length - 1] <= round - 32) {
        break;
      }
    }

    return K.slice(0, 32);
  }

  /**
   * Compute signed 32-bit PDF /P permissions integer per ISO 32000-2 Table 22.
   */
  function computePermissionsInt(permissions) {
    const perms = permissions || {};
    // Reserved bits 7-8 (0xC0) and 13-32 (0xFFFFF000) must be 1; bits 1-2 must be 0.
    // Bit 10 (0x0200, accessibility extraction) is enabled by default per PDF 2.0.
    let p = 0xfffff0c0 | 0x0200;
    if (perms.allowPrint) {
      // Bit 3 (print) + Bit 12 (high-resolution print)
      p |= 0x0004 | 0x0800;
    }
    if (perms.allowCopy) {
      // Bit 5 (copy or extract text and graphics)
      p |= 0x0010;
    }
    if (perms.allowModify) {
      // Bit 4 (modify contents) + Bit 6 (annotations/forms) + Bit 9 (fill forms) + Bit 11 (assemble)
      p |= 0x0008 | 0x0020 | 0x0100 | 0x0400;
    }
    return p | 0;
  }

  async function encryptWithFek(fekCryptoKey, plainBytes) {
    const iv = randomBytes(16);
    const ciphertext = new Uint8Array(
      await global.crypto.subtle.encrypt(
        { name: "AES-CBC", iv: iv },
        fekCryptoKey,
        plainBytes
      )
    );
    return concatBytes(iv, ciphertext);
  }

  /**
   * Encrypt PDF bytes using ISO 32000-2 AES-256 (/V 5 /R 6).
   *
   * @param {Uint8Array|ArrayBuffer} inputBytes - Unencrypted PDF bytes
   * @param {Object} options
   * @param {string} options.userPassword - Required open/user password
   * @param {string} [options.ownerPassword] - Owner/permissions password (random if omitted/empty)
   * @param {Object} [options.permissions] - { allowPrint, allowCopy, allowModify }
   * @returns {Promise<Uint8Array>} AES-256 encrypted PDF bytes
   */
  async function encryptPdfBytes(inputBytes, options) {
    if (!global.PDFLib) {
      throw new Error("PDFLib is not loaded");
    }
    if (!global.crypto || !global.crypto.subtle) {
      throw new Error("Web Crypto API is required for AES-256 PDF encryption");
    }

    const opts = options || {};
    const userPassBytes = preparePasswordBytes(opts.userPassword || "");
    const ownerPassword = opts.ownerPassword || generateRandomOwnerPassword();
    const ownerPassBytes = preparePasswordBytes(ownerPassword);

    const {
      PDFDocument,
      PDFDict,
      PDFArray,
      PDFName,
      PDFNumber,
      PDFBool,
      PDFString,
      PDFHexString,
      PDFRawStream,
      PDFWriter
    } = global.PDFLib;

    // Normalize input PDF without object streams so every stream is a PDFRawStream
    // and Info metadata is finalized prior to encrypting all objects.
    const loadedDoc = await PDFDocument.load(inputBytes);
    const normalizedBytes = await loadedDoc.save({
      useObjectStreams: false,
      addDefaultPage: false
    });
    const doc = await PDFDocument.load(normalizedBytes);
    const context = doc.context;

    // 1. Generate 32-byte File Encryption Key (FEK)
    const fek = randomBytes(32);

    // 2. Algorithm 8: Compute /U (48 bytes) and /UE (32 bytes)
    const uValSalt = randomBytes(8);
    const uKeySalt = randomBytes(8);
    const uHash = await computeHash2B(userPassBytes, uValSalt, EMPTY_BYTES);
    const U = concatBytes(uHash, uValSalt, uKeySalt);
    const uEncKey = await computeHash2B(userPassBytes, uKeySalt, EMPTY_BYTES);
    const UE = await aesCbcNoPad(uEncKey, ZERO_IV_16, fek);

    // 3. Algorithm 9: Compute /O (48 bytes) and /OE (32 bytes)
    const oValSalt = randomBytes(8);
    const oKeySalt = randomBytes(8);
    const oHash = await computeHash2B(ownerPassBytes, oValSalt, U);
    const O = concatBytes(oHash, oValSalt, oKeySalt);
    const oEncKey = await computeHash2B(ownerPassBytes, oKeySalt, U);
    const OE = await aesCbcNoPad(oEncKey, ZERO_IV_16, fek);

    // 4. Algorithm 10: Compute /P and /Perms (16 bytes)
    const pSigned = computePermissionsInt(opts.permissions);
    const pUnsigned = pSigned >>> 0;
    const permsPlain = new Uint8Array(16);
    permsPlain[0] = pUnsigned & 0xff;
    permsPlain[1] = (pUnsigned >>> 8) & 0xff;
    permsPlain[2] = (pUnsigned >>> 16) & 0xff;
    permsPlain[3] = (pUnsigned >>> 24) & 0xff;
    permsPlain[4] = 0xff;
    permsPlain[5] = 0xff;
    permsPlain[6] = 0xff;
    permsPlain[7] = 0xff;
    permsPlain[8] = 0x54; // 'T' (EncryptMetadata = true)
    permsPlain[9] = 0x61; // 'a'
    permsPlain[10] = 0x64; // 'd'
    permsPlain[11] = 0x62; // 'b'
    permsPlain.set(randomBytes(4), 12);
    // Single-block AES-256-CBC with zero IV is mathematically identical to AES-256-ECB
    const Perms = await aesCbcNoPad(fek, ZERO_IV_16, permsPlain);

    // 5. Algorithm 1.A: Encrypt all strings and streams in the document directly with FEK
    const fekCryptoKey = await global.crypto.subtle.importKey(
      "raw",
      fek,
      { name: "AES-CBC" },
      false,
      ["encrypt"]
    );

    async function encryptPdfObject(obj) {
      if (obj instanceof PDFString || obj instanceof PDFHexString) {
        const plain = obj.asBytes();
        const encrypted = await encryptWithFek(fekCryptoKey, plain);
        return PDFHexString.of(bytesToHex(encrypted));
      }
      if (obj instanceof PDFDict) {
        const entries = obj.entries();
        for (let i = 0; i < entries.length; i++) {
          const key = entries[i][0];
          const val = entries[i][1];
          const updated = await encryptPdfObject(val);
          if (updated !== val) {
            obj.set(key, updated);
          }
        }
        return obj;
      }
      if (obj instanceof PDFArray) {
        const size = obj.size();
        for (let i = 0; i < size; i++) {
          const val = obj.get(i);
          const updated = await encryptPdfObject(val);
          if (updated !== val) {
            obj.set(i, updated);
          }
        }
        return obj;
      }
      return obj;
    }

    const indirectObjects = context.enumerateIndirectObjects();
    for (let i = 0; i < indirectObjects.length; i++) {
      const ref = indirectObjects[i][0];
      const obj = indirectObjects[i][1];

      if (obj instanceof PDFRawStream) {
        await encryptPdfObject(obj.dict);
        const encryptedContents = await encryptWithFek(fekCryptoKey, obj.contents);
        obj.dict.set(PDFName.of("Length"), PDFNumber.of(encryptedContents.length));
        context.assign(ref, PDFRawStream.of(obj.dict, encryptedContents));
      } else {
        const updated = await encryptPdfObject(obj);
        if (updated !== obj) {
          context.assign(ref, updated);
        }
      }
    }

    // 6. Build and register the /Encrypt dictionary (after encrypting all other objects)
    const stdCfDict = PDFDict.withContext(context);
    stdCfDict.set(PDFName.of("Type"), PDFName.of("CryptFilter"));
    stdCfDict.set(PDFName.of("AuthEvent"), PDFName.of("DocOpen"));
    stdCfDict.set(PDFName.of("CFM"), PDFName.of("AESV3"));
    stdCfDict.set(PDFName.of("Length"), PDFNumber.of(32));

    const cfDict = PDFDict.withContext(context);
    cfDict.set(PDFName.of("StdCF"), stdCfDict);

    const encryptDict = PDFDict.withContext(context);
    encryptDict.set(PDFName.of("Filter"), PDFName.of("Standard"));
    encryptDict.set(PDFName.of("V"), PDFNumber.of(5));
    encryptDict.set(PDFName.of("R"), PDFNumber.of(6));
    encryptDict.set(PDFName.of("Length"), PDFNumber.of(256));
    encryptDict.set(PDFName.of("P"), PDFNumber.of(pSigned));
    encryptDict.set(PDFName.of("O"), PDFHexString.of(bytesToHex(O)));
    encryptDict.set(PDFName.of("U"), PDFHexString.of(bytesToHex(U)));
    encryptDict.set(PDFName.of("OE"), PDFHexString.of(bytesToHex(OE)));
    encryptDict.set(PDFName.of("UE"), PDFHexString.of(bytesToHex(UE)));
    encryptDict.set(PDFName.of("Perms"), PDFHexString.of(bytesToHex(Perms)));
    encryptDict.set(PDFName.of("StmF"), PDFName.of("StdCF"));
    encryptDict.set(PDFName.of("StrF"), PDFName.of("StdCF"));
    encryptDict.set(PDFName.of("EncryptMetadata"), PDFBool.True);
    encryptDict.set(PDFName.of("CF"), cfDict);

    const encryptRef = context.register(encryptDict);
    context.trailerInfo.Encrypt = encryptRef;

    // Trailer /ID must be unencrypted hex strings
    const fileIdHex = bytesToHex(randomBytes(16));
    const idArray = PDFArray.withContext(context);
    idArray.push(PDFHexString.of(fileIdHex));
    idArray.push(PDFHexString.of(fileIdHex));
    context.trailerInfo.ID = idArray;

    // 7. Serialize directly via PDFWriter so PDFDocument.save() does not rewrite /Info
    return await PDFWriter.forContext(context, Infinity).serializeToBuffer();
  }

  global.PDFEncryptAES256 = {
    encryptPdfBytes: encryptPdfBytes,
    generateRandomOwnerPassword: generateRandomOwnerPassword
  };
})(typeof window !== "undefined" ? window : globalThis);

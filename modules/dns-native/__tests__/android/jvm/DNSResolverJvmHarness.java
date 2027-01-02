package com.dnsnative;

import android.net.ConnectivityManager;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.xbill.DNS.Lookup;

public final class DNSResolverJvmHarness {
    private interface CheckedRunnable {
        void run() throws Exception;
    }

    // Setup-synchronisation budget only: how long to wait for a test seam to be
    // reached before declaring the harness itself broken. A 1s budget failed on a
    // loaded CI runner ("stalled resolver seam was not entered") for a test that
    // passes locally. The deadline bounds under test are the nanoTime checks
    // below and are deliberately NOT derived from this.
    private static final long SEAM_LATCH_TIMEOUT_SECONDS = 10L;

    // Upper bound for a stalled lookup, measured from seam entry. Sits between the
    // injected 1s native timeout and the 10s release latch: if the native timeout
    // stopped bounding the stall, the lookup would run to that latch and blow this.
    private static final long STALL_BOUND_NANOS = TimeUnit.SECONDS.toNanos(5);

    private static int failures;

    private DNSResolverJvmHarness() {}

    public static void main(String[] args) throws Exception {
        runCase("parser-transactionality-and-utf8", DNSResolverJvmHarness::testParserBoundaries);
        runCase("dns-label-identity", DNSResolverJvmHarness::testDnsLabelIdentity);
        runCase("cname-does-not-escape-selected-zone", DNSResolverJvmHarness::testCnameDoesNotEscapeSelectedZone);
        runCase(
            "txt-utf8-split-across-character-strings",
            DNSResolverJvmHarness::testTxtUtf8SplitAcrossCharacterStrings
        );
        runCase(
            "txt-utf8-split-positions-and-single-byte-strings",
            DNSResolverJvmHarness::testTxtUtf8SplitPositionsAndSingleByteStrings
        );
        runCase("expanded-dns-name-boundaries", DNSResolverJvmHarness::testExpandedNameBoundaries);
        // doh-body-size-boundaries removed with the Cloudflare DoH transport: it drove
        // readDnsMessageBody, which no longer exists. See androidDnsResolver.policy.spec.ts,
        // which now forbids HttpURLConnection in this resolver outright.
        runCase(
            "stalled-resolution-deadline-and-cleanup",
            DNSResolverJvmHarness::testStalledResolutionDeadlineAndCleanup
        );
        runCase(
            "expired-caller-deadline-before-io",
            DNSResolverJvmHarness::testExpiredCallerDeadlineBeforeIo
        );
        runCase(
            "raw-failures-do-not-start-unowned-fallback",
            DNSResolverJvmHarness::testRawFailuresDoNotStartUnownedFallback
        );
        runCase(
            "raw-txt-utf8-and-fresh-identical-queries",
            DNSResolverJvmHarness::testRawTxtUtf8AndFreshIdenticalQueries
        );
        runCase(
            "short-caller-deadline-bounds-fallback",
            DNSResolverJvmHarness::testShortCallerDeadlineBoundsFallback
        );
        runCase(
            "cancelled-identical-queries-release-raw-udp-workers",
            DNSResolverJvmHarness::testCancelledIdenticalQueriesReleaseRawUdpWorkers
        );
        runCase(
            "cancel-during-host-resolution-blocks-raw-udp",
            DNSResolverJvmHarness::testCancelDuringHostResolutionBlocksRawUdp
        );
        runCase(
            "cancelled-host-lookups-do-not-retain-query-workers",
            DNSResolverJvmHarness::testCancelledHostLookupsDoNotRetainQueryWorkers
        );
        runCase(
            "platform-resolver-timeout-cancels-signal",
            DNSResolverJvmHarness::testPlatformResolverTimeoutCancelsSignal
        );

        runCase(
            "js-sanitizer-config-uses-android-supported-regex-flags",
            DNSResolverJvmHarness::testJsSanitizerConfigUsesAndroidSupportedRegexFlags
        );
        runCase(
            "spoofed-wrong-txid-ignored",
            DNSResolverJvmHarness::testSpoofedWrongTxidIgnored
        );
        runCase(
            "encode-domain-name-does-not-renormalize",
            DNSResolverJvmHarness::testEncodeDomainNameDoesNotRenormalize
        );
        runCase(
            "custom-combining-marks-runs-on-ascii",
            DNSResolverJvmHarness::testCustomCombiningMarksRunsOnAscii
        );

        if (failures != 0) {
            throw new AssertionError(failures + " executable DNSResolver case(s) failed");
        }
    }

    private static void runCase(String name, CheckedRunnable test) {
        try {
            test.run();
            System.out.println("PASS " + name);
        } catch (Throwable error) {
            failures++;
            System.out.println("FAIL " + name + ": " + error);
        }
    }

    private static void testDnsLabelIdentity() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        Method parse = DNSResolver.class.getDeclaredMethod(
            "parseDnsTxtResponse", byte[].class, int.class, String.class);
        parse.setAccessible(true);
        try {
            String expected = "test.llm.pieter.com";
            List<?> valid = (List<?>) parse.invoke(resolver,
                dnsResponse(0x1234, "TEST.LLM.PIETER.COM", new byte[][] { bytes(2, 'o', 'k') }),
                0x1234, expected);
            require(valid.equals(Arrays.asList("ok")), "ASCII case/compressed owner was rejected");

            for (boolean forgedQuestion : new boolean[] { true, false }) {
                byte[] packet = nameIdentityResponse(expected, expected, forgedQuestion);
                if (forgedQuestion) {
                    expectDnsError(() -> parse.invoke(resolver, packet, 0x1234, expected),
                        DNSResolver.DNSError.Type.QUERY_FAILED);
                } else {
                    require(((List<?>) parse.invoke(resolver, packet, 0x1234, expected)).isEmpty(),
                        "one dotted wire label matched a multi-label answer owner");
                }
            }
            for (boolean forgedQuestion : new boolean[] { true, false }) {
                byte[] packet = nameIdentityResponse("k.llm.pieter.com", "\u212A.llm.pieter.com", forgedQuestion);
                if (forgedQuestion) {
                    expectDnsError(() -> parse.invoke(resolver, packet, 0x1234, "k.llm.pieter.com"),
                        DNSResolver.DNSError.Type.QUERY_FAILED);
                } else {
                    require(((List<?>) parse.invoke(resolver, packet, 0x1234, "k.llm.pieter.com")).isEmpty(),
                        "non-ASCII wire owner matched ASCII expected name");
                }
            }
        } finally {
            resolver.cleanup();
        }
    }

    private static byte[] nameIdentityResponse(String expected, String forged, boolean forgedQuestion)
        throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        writeU16(output, 0x1234);
        writeU16(output, 0x8180);
        writeU16(output, 1);
        writeU16(output, 1);
        writeU16(output, 0);
        writeU16(output, 0);
        if (forgedQuestion) writeForgedName(output, forged);
        else writeName(output, expected);
        writeU16(output, 16);
        writeU16(output, 1);
        if (forgedQuestion) writeU16(output, 0xC00C);
        else writeForgedName(output, forged);
        writeU16(output, 16);
        writeU16(output, 1);
        writeU32(output, 60);
        writeU16(output, 3);
        output.write(bytes(2, 'o', 'k'));
        return output.toByteArray();
    }

    private static void writeForgedName(ByteArrayOutputStream output, String name) throws Exception {
        // A literal dot belongs to this single label; it is not a wire separator.
        for (String label : name.startsWith("\u212A") ? name.split("\\.") : new String[] { name }) {
            byte[] encoded = label.getBytes(StandardCharsets.UTF_8);
            output.write(encoded.length);
            output.write(encoded);
        }
        output.write(0);
    }

    private static void testCnameDoesNotEscapeSelectedZone() throws Exception {
        Lookup.resetRunCount();
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        AtomicInteger packetCount = new AtomicInteger();
        String queryName = "alias.llm.pieter.com";
        ByteArrayOutputStream cname = new ByteArrayOutputStream();
        writeName(cname, "outside.example");
        byte[] rdata = cname.toByteArray();
        Thread responder = new Thread(() -> {
            byte[] payload = new byte[2048];
            try {
                for (int index = 0; index < 3; index++) {
                    DatagramPacket request = new DatagramPacket(payload, payload.length);
                    serverSocket.receive(request);
                    byte[] expectedQueryName = dnsResponse(0, queryName, new byte[0][]);
                    require(Arrays.equals(Arrays.copyOfRange(payload, 12, request.getLength()),
                        Arrays.copyOfRange(expectedQueryName, 12, expectedQueryName.length)),
                        "query followed an alias outside the selected zone");
                    packetCount.incrementAndGet();
                    byte[] response = dnsResponse(((payload[0] & 0xFF) << 8) | (payload[1] & 0xFF),
                        queryName, new byte[][] { rdata });
                    response[response.length - rdata.length - 9] = 5; // CNAME type, not TXT.
                    serverSocket.send(new DatagramPacket(response, response.length,
                        request.getAddress(), request.getPort()));
                }
            } catch (Exception ignored) {
                // Packet count and completion expose malformed responder/setup behavior.
            }
        }, "DNSAliasResponder");
        responder.setDaemon(true);
        responder.start();
        DNSResolver resolver = new DNSResolver(null, host -> loopback, 9_500L);
        try {
            Throwable failure = resolver.queryTXT("llm.pieter.com", queryName,
                serverSocket.getLocalPort(), System.currentTimeMillis() + 3_000L)
                .handle((records, error) -> error).get(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            assertDnsError(rootCause(failure), DNSResolver.DNSError.Type.NO_RECORDS_FOUND);
            require(packetCount.get() == 3, "raw no-answer retry positive control did not run");
            require(Lookup.getRunCount() == 0, "CNAME entered an alias-following Lookup");
            awaitNoActiveQueries(resolver);
        } finally {
            serverSocket.close();
            responder.join(1_000L);
            resolver.cleanup();
        }
    }

    private static void testParserBoundaries() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        try {
            Method parser = DNSResolver.class.getDeclaredMethod(
                "parseDnsTxtResponse",
                byte[].class,
                int.class,
                String.class
            );
            parser.setAccessible(true);

            String queryName = "test.llm.pieter.com";
            int transactionId = 0x1234;
            @SuppressWarnings("unchecked")
            List<String> positive = (List<String>) parser.invoke(
                resolver,
                dnsResponse(transactionId, queryName, new byte[][] {
                    new byte[] { 2, 'o', 'k' }
                }),
                transactionId,
                queryName
            );
            require(positive.size() == 1 && "ok".equals(positive.get(0)), "valid TXT control failed");

            expectDnsError(() -> parser.invoke(
                resolver,
                dnsResponse(transactionId, queryName, new byte[][] {
                    new byte[] { 2, 'o', 'k' },
                    new byte[] { 5, 'x' }
                }),
                transactionId,
                queryName
            ), DNSResolver.DNSError.Type.QUERY_FAILED);

            expectDnsError(() -> parser.invoke(
                resolver,
                dnsResponse(transactionId, queryName, new byte[][] {
                    new byte[] { 2, (byte) 0xC3, 0x28 }
                }),
                transactionId,
                queryName
            ), DNSResolver.DNSError.Type.QUERY_FAILED);
        } finally {
            resolver.cleanup();
        }
    }

    // RFC 1035 lets a server cut a TXT RR into 255-byte character-strings at any
    // byte. An incomplete UTF-8 sequence at the end of one string must carry into
    // the next string of the same RR; it must never carry across RRs or survive the
    // end of the RR, and a malformed continuation still rejects the answer.
    private static void testTxtUtf8SplitAcrossCharacterStrings() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        try {
            Method parser = DNSResolver.class.getDeclaredMethod(
                "parseDnsTxtResponse",
                byte[].class,
                int.class,
                String.class
            );
            parser.setAccessible(true);
            String queryName = "split.llm.pieter.com";
            int transactionId = 0x2345;

            ByteArrayOutputStream twoByteSplit = new ByteArrayOutputStream();
            twoByteSplit.write(255);
            for (int i = 0; i < 254; i++) twoByteSplit.write('a');
            twoByteSplit.write(0xC3); // lead byte of U+00E7
            twoByteSplit.write(2);
            twoByteSplit.write(0xA7);
            twoByteSplit.write('o');
            @SuppressWarnings("unchecked")
            List<String> twoByte = (List<String>) parser.invoke(
                resolver,
                dnsResponse(transactionId, queryName, new byte[][] { twoByteSplit.toByteArray() }),
                transactionId,
                queryName
            );
            require(
                twoByte.size() == 2 && String.join("", twoByte).equals(repeat('a', 254) + "\u00e7o"),
                "2-byte character split across character-strings did not decode: " + twoByte.size()
            );

            @SuppressWarnings("unchecked")
            List<String> emoji = (List<String>) parser.invoke(
                resolver,
                dnsResponse(transactionId, queryName, new byte[][] {
                    bytes(1, 0xF0, 1, 0x9F, 3, 0x98, 0x80, '!')
                }),
                transactionId,
                queryName
            );
            require(
                emoji.equals(Arrays.asList("\uD83D\uDE00!")),
                "4-byte emoji split across three character-strings did not decode"
            );

            // Negative controls: incomplete at end of RR, carry across RRs, and a
            // carried lead byte followed by a non-continuation byte.
            for (byte[][] rdatas : new byte[][][] {
                { bytes(2, 'a', 0xC3) },
                { bytes(2, 'a', 0xC3), bytes(2, 0xA7, 'o') },
                { bytes(2, 'a', 0xC3, 1, 0x28) }
            }) {
                expectDnsError(() -> parser.invoke(
                    resolver,
                    dnsResponse(transactionId, queryName, rdatas),
                    transactionId,
                    queryName
                ), DNSResolver.DNSError.Type.QUERY_FAILED);
            }
        } finally {
            resolver.cleanup();
        }
    }

    // The resolver computes the incomplete UTF-8 suffix itself and decodes each
    // complete prefix in one call, as ios/DNSNative/DNSResolver.swift does. Expected
    // groupings follow the Swift decodeTXTCharacterStrings semantics: a string whose
    // bytes are all carried adds no result, and the character joins the next string.
    private static void testTxtUtf8SplitPositionsAndSingleByteStrings() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        try {
            Method parser = DNSResolver.class.getDeclaredMethod(
                "parseDnsTxtResponse",
                byte[].class,
                int.class,
                String.class
            );
            parser.setAccessible(true);
            String queryName = "carry.llm.pieter.com";
            int transactionId = 0x3456;
            String grinning = "\uD83D\uDE00";

            Object[][] positives = new Object[][] {
                // 3+1: the case an ICU decoder holding the partial sequence overflowed.
                { bytes(3, 0xF0, 0x9F, 0x98, 2, 0x80, 'a'), Arrays.asList(grinning + "a") },
                // 1+3 after ASCII in the same string.
                { bytes(2, 'a', 0xF0, 3, 0x9F, 0x98, 0x80), Arrays.asList("a", grinning) },
                // 2+2 followed by ASCII.
                { bytes(2, 0xF0, 0x9F, 3, 0x98, 0x80, 'b'), Arrays.asList(grinning + "b") },
                // 3-byte U+20AC split 2+1, and an empty string between carried bytes.
                { bytes(2, 0xE2, 0x82, 0, 1, 0xAC), Arrays.asList("\u20AC") },
                // Surrogate pairs back to back, split 3+(1+3)+1.
                {
                    bytes(3, 0xF0, 0x9F, 0x98, 4, 0x80, 0xF0, 0x9F, 0x98, 1, 0x80),
                    Arrays.asList(grinning, grinning)
                }
            };
            for (Object[] positive : positives) {
                @SuppressWarnings("unchecked")
                List<String> decoded = (List<String>) parser.invoke(
                    resolver,
                    dnsResponse(transactionId, queryName, new byte[][] { (byte[]) positive[0] }),
                    transactionId,
                    queryName
                );
                require(
                    decoded.equals(positive[1]),
                    "split UTF-8 decoded as " + decoded + " instead of " + positive[1]
                );
            }

            // 100 one-byte character-strings, each one byte of U+00E7 (C3 | A7).
            ByteArrayOutputStream singleBytes = new ByteArrayOutputStream();
            List<String> expectedSingles = new ArrayList<>();
            for (int i = 0; i < 50; i++) {
                singleBytes.write(1);
                singleBytes.write(0xC3);
                singleBytes.write(1);
                singleBytes.write(0xA7);
                expectedSingles.add("\u00e7");
            }
            @SuppressWarnings("unchecked")
            List<String> singles = (List<String>) parser.invoke(
                resolver,
                dnsResponse(transactionId, queryName, new byte[][] { singleBytes.toByteArray() }),
                transactionId,
                queryName
            );
            require(
                singles.equals(expectedSingles),
                "one-byte character-strings decoded as " + singles.size() + " result(s)"
            );

            // Negative controls: an invalid lead byte before another string, a carried
            // overlong 3-byte prefix, a truncated 4-byte sequence at the end of the RR,
            // and a lone continuation byte after a completed character.
            for (byte[] rdata : new byte[][] {
                bytes(1, 0xF5, 3, 0x80, 0x80, 0x80),
                bytes(2, 0xE0, 0x80, 1, 0x80),
                bytes(3, 0xF0, 0x9F, 0x98),
                bytes(2, 0xC3, 0xA7, 1, 0x80)
            }) {
                expectDnsError(() -> parser.invoke(
                    resolver,
                    dnsResponse(transactionId, queryName, new byte[][] { rdata }),
                    transactionId,
                    queryName
                ), DNSResolver.DNSError.Type.QUERY_FAILED);
            }
        } finally {
            resolver.cleanup();
        }
    }

    // The owned raw path must preserve UTF-8 split across character-strings and
    // send a fresh query for each request, including identical prompts.
    private static void testSpoofedWrongTxidIgnored() throws Exception {
        String queryName = "spoof.llm.pieter.com";
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        Thread responder = new Thread(() -> {
            byte[] payload = new byte[2048];
            try {
                DatagramPacket request = new DatagramPacket(payload, payload.length);
                serverSocket.receive(request);
                int txId = ((payload[0] & 0xFF) << 8) | (payload[1] & 0xFF);
                int wrongTxId = (txId ^ 0x55AA) & 0xFFFF;
                // Send a short 12-byte wrong-TXID datagram before a longer valid response
                // so DatagramPacket.setLength reset is exercised against truncation.
                byte[] shortSpoofed = new byte[] {
                    (byte) ((wrongTxId >> 8) & 0xFF), (byte) (wrongTxId & 0xFF),
                    (byte) 0x81, (byte) 0x80, 0, 1, 0, 0, 0, 0, 0, 0
                };
                byte[] spoofed = dnsResponse(wrongTxId, queryName, new byte[][] { bytes(5, 'b', 'a', 'd', 'i', 'd') });
                byte[] valid = dnsResponse(txId, queryName, new byte[][] { bytes(4, 'g', 'o', 'o', 'd') });
                serverSocket.send(new DatagramPacket(shortSpoofed, shortSpoofed.length, request.getAddress(), request.getPort()));
                serverSocket.send(new DatagramPacket(spoofed, spoofed.length, request.getAddress(), request.getPort()));
                serverSocket.send(new DatagramPacket(valid, valid.length, request.getAddress(), request.getPort()));
            } catch (Exception ignored) {
                // Assertion on returned TXT exposes responder failure.
            }
        }, "DNSSpoofResponder");
        responder.setDaemon(true);
        responder.start();

        DNSResolver resolver = new DNSResolver(null, host -> loopback, 9_500L);
        try {
            List<String> records = resolver.queryTXT(
                "llm.pieter.com",
                queryName,
                serverSocket.getLocalPort(),
                System.currentTimeMillis() + 3_000L
            ).get(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            require(records.equals(Arrays.asList("good")), "wrong-TXID datagram was not dropped");
            awaitNoActiveQueries(resolver);
        } finally {
            serverSocket.close();
            responder.join(1_000L);
            resolver.cleanup();
        }
    }

    private static void testRawTxtUtf8AndFreshIdenticalQueries() throws Exception {
        Lookup.resetRunCount();
        String queryName = "rawutf8.llm.pieter.com";
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        AtomicInteger packetCount = new AtomicInteger();
        Thread responder = new Thread(() -> {
            byte[] payload = new byte[2048];
            try {
                for (int index = 0; index < 2; index++) {
                    DatagramPacket request = new DatagramPacket(payload, payload.length);
                    serverSocket.receive(request);
                    packetCount.incrementAndGet();
                    byte[] response = dnsResponse(
                        ((payload[0] & 0xFF) << 8) | (payload[1] & 0xFF),
                        queryName,
                        new byte[][] { bytes(5, 'n', 0xC3, 0xA3, 'o', ' ',
                            5, 'o', 'k', ' ', 0xF0, 0x9F, 3, 0x98, 0x80, '!') }
                    );
                    serverSocket.send(new DatagramPacket(response, response.length,
                        request.getAddress(), request.getPort()));
                }
            } catch (Exception ignored) {
                // Query completion and packet count expose responder failures.
            }
        }, "DNSRawUtf8Responder");
        responder.setDaemon(true);
        responder.start();

        DNSResolver resolver = new DNSResolver(null, host -> loopback, 9_500L);
        try {
            for (int index = 0; index < 2; index++) {
                List<String> records = resolver.queryTXT("llm.pieter.com", queryName,
                    serverSocket.getLocalPort(), System.currentTimeMillis() + 3_000L)
                    .get(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
                require(records.equals(Arrays.asList("n\u00e3o ", "ok ", "\uD83D\uDE00!")),
                    "raw TXT UTF-8 strings were not preserved");
            }
            require(packetCount.get() == 2, "identical prompt reused a cached answer");
            require(Lookup.getRunCount() == 0, "raw success entered an unowned fallback");
            awaitNoActiveQueries(resolver);
        } finally {
            serverSocket.close();
            responder.join(1_000L);
            resolver.cleanup();
        }
    }

    private static byte[] bytes(int... values) {
        byte[] result = new byte[values.length];
        for (int i = 0; i < values.length; i++) result[i] = (byte) values[i];
        return result;
    }

    private static String repeat(char value, int count) {
        char[] chars = new char[count];
        Arrays.fill(chars, value);
        return new String(chars);
    }

    // The exact descriptors modules/dns-native/constants.ts sends through
    // configureSanitizer. Android's ICU-backed java.util.regex throws
    // "UNICODE_CHARACTER_CLASS flag not supported", which failed the whole
    // configuration on every Android device and disabled the native rung. A
    // desktop JVM accepts the flag, so the compiled flags are checked directly.
    private static void testJsSanitizerConfigUsesAndroidSupportedRegexFlags() throws Exception {
        Map<String, Object> config = new HashMap<>();
        config.put("unicodeNormalization", "NFKD");
        config.put("spaceReplacement", "-");
        config.put("maxLabelLength", 63.0);
        config.put("allowedServers", Arrays.asList("llm.pieter.com", "ch.at"));
        config.put("whitespace", regex("\\s+", "g"));
        config.put("invalidChars", regex("[^a-z0-9-]", "g"));
        config.put("dashCollapse", regex("-{2,}", "g"));
        config.put("edgeDashes", regex("^-+|-+$", "g"));
        config.put("combiningMarks", regex("\\p{M}+", "gu"));

        DNSResolver.SanitizerConfig parsed = DNSResolver.SanitizerConfig.fromMap(config);
        for (Pattern pattern : Arrays.asList(
            parsed.whitespacePattern,
            parsed.invalidCharsPattern,
            parsed.dashCollapsePattern,
            parsed.edgeDashesPattern,
            parsed.combiningMarksPattern
        )) {
            require(
                (pattern.flags() & Pattern.UNICODE_CHARACTER_CLASS) == 0,
                "pattern uses UNICODE_CHARACTER_CLASS, which Android rejects: " + pattern.pattern()
            );
        }
        require(
            parsed.combiningMarksPattern.matcher("c\u0327a\u0303o").replaceAll("").equals("cao"),
            "combining marks were not stripped without UNICODE_CHARACTER_CLASS"
        );
        require(
            new DNSResolver(null).configureSanitizer(config),
            "JavaScript sanitizer config was not applied"
        );
    }

    private static void testCustomCombiningMarksRunsOnAscii() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        try {
            Map<String, Object> custom = new HashMap<>();
            custom.put("unicodeNormalization", "NFKD");
            custom.put("spaceReplacement", "-");
            custom.put("maxLabelLength", 63.0);
            custom.put("allowedServers", Arrays.asList("llm.pieter.com", "ch.at"));
            custom.put("whitespace", regex("\\s+", "g"));
            custom.put("invalidChars", regex("[^a-z0-9-]", "g"));
            custom.put("dashCollapse", regex("-{2,}", "g"));
            custom.put("edgeDashes", regex("^-+|-+$", "g"));
            // Custom pattern targeting an ASCII character must still execute on ASCII inputs.
            custom.put("combiningMarks", regex("x+", "g"));

            require(resolver.configureSanitizer(custom), "custom sanitizer config was not applied");
            Method normalize = DNSResolver.class.getDeclaredMethod("normalizeQueryName", String.class);
            normalize.setAccessible(true);
            String result = (String) normalize.invoke(resolver, "axbxc.llm.pieter.com");
            require(
                "abc.llm.pieter.com".equals(result),
                "custom combiningMarksPattern was skipped on ASCII input: " + result
            );
        } finally {
            resolver.cleanup();
        }
    }

    private static void testEncodeDomainNameDoesNotRenormalize() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        Method encode = DNSResolver.class.getDeclaredMethod("encodeDomainName", String.class);
        encode.setAccessible(true);

        Map<String, Object> hostile = new HashMap<>();
        hostile.put("unicodeNormalization", "NFKD");
        hostile.put("spaceReplacement", "-");
        hostile.put("maxLabelLength", 63.0);
        hostile.put("allowedServers", Arrays.asList("llm.pieter.com", "ch.at"));
        hostile.put("whitespace", regex("\\s+", "g"));
        hostile.put("invalidChars", regex("[^a-z0-9-]", "g"));
        hostile.put("dashCollapse", regex("-{2,}", "g"));
        // Would strip the leading character if encodeDomainName re-ran normalizeQueryName.
        hostile.put("edgeDashes", regex("^[a-z]", "g"));
        hostile.put("combiningMarks", regex("\\p{M}+", "gu"));

        Map<String, Object> defaults = new HashMap<>(hostile);
        defaults.put("edgeDashes", regex("^-+|-+$", "g"));

        try {
            resolver.configureSanitizer(hostile);
            byte[] wire = (byte[]) encode.invoke(resolver, "a.llm.pieter.com");
            require(
                Arrays.equals(wire, new byte[] {
                    1, 'a',
                    3, 'l', 'l', 'm',
                    6, 'p', 'i', 'e', 't', 'e', 'r',
                    3, 'c', 'o', 'm',
                    0
                }),
                "encodeDomainName mutated a validated FQDN"
            );

            for (String invalid : Arrays.asList("A.llm.pieter.com", "a..llm.pieter.com", "a$.llm.pieter.com")) {
                boolean rejected = false;
                try {
                    encode.invoke(resolver, invalid);
                } catch (InvocationTargetException e) {
                    rejected = e.getCause() instanceof DNSResolver.DNSError;
                }
                require(rejected, "encodeDomainName accepted invalid FQDN: " + invalid);
            }
        } finally {
            resolver.configureSanitizer(defaults);
        }
    }

    private static Map<String, Object> regex(String pattern, String flags) {
        Map<String, Object> descriptor = new HashMap<>();
        descriptor.put("pattern", pattern);
        descriptor.put("flags", flags);
        return descriptor;
    }

    private static void testExpandedNameBoundaries() throws Exception {
        DNSResolver resolver = new DNSResolver(null);
        try {
            Method readName = DNSResolver.class.getDeclaredMethod("readName", byte[].class, int.class);
            readName.setAccessible(true);
            for (int wireLength : new int[] { 255, 256 }) {
                ByteArrayOutputStream name = new ByteArrayOutputStream();
                for (int length : new int[] { 63, 63, 63, wireLength - 194 }) {
                    name.write(length);
                    for (int i = 0; i < length; i++) name.write('a');
                }
                name.write(0);
                require(name.size() == wireLength, "incorrect expanded-name fixture length");
                for (boolean compressed : new boolean[] { false, true }) {
                    ByteArrayOutputStream packet = new ByteArrayOutputStream();
                    packet.write(new byte[12]);
                    packet.write(name.toByteArray());
                    int offset = compressed ? packet.size() : 12;
                    if (compressed) {
                        packet.write(0xC0);
                        packet.write(0x0C);
                    }
                    byte[] bytes = packet.toByteArray();
                    if (wireLength == 255) {
                        Object parsed = readName.invoke(resolver, bytes, offset);
                        Field nextOffset = parsed.getClass().getDeclaredField("nextOffset");
                        nextOffset.setAccessible(true);
                        require((int) nextOffset.get(parsed) == bytes.length, "valid name consumed wrong bytes");
                    } else {
                        expectDnsError(() -> readName.invoke(resolver, bytes, offset),
                            DNSResolver.DNSError.Type.QUERY_FAILED);
                    }
                }
            }
            // Reject pointers into the 12-byte DNS header or forward in the packet.
            byte[] headerPointer = new byte[14];
            headerPointer[12] = (byte) 0xC0;
            headerPointer[13] = 0x00;
            expectDnsError(() -> readName.invoke(resolver, headerPointer, 12),
                DNSResolver.DNSError.Type.QUERY_FAILED);
            byte[] forwardPointer = new byte[18];
            forwardPointer[12] = (byte) 0xC0;
            forwardPointer[13] = 0x0E;
            forwardPointer[14] = 1;
            forwardPointer[15] = 'a';
            forwardPointer[16] = 0;
            expectDnsError(() -> readName.invoke(resolver, forwardPointer, 12),
                DNSResolver.DNSError.Type.QUERY_FAILED);
        } finally {
            resolver.cleanup();
        }
    }

    private static void testStalledResolutionDeadlineAndCleanup() throws Exception {
        Class<?> hostResolverType = Class.forName("com.dnsnative.DNSResolver$HostResolver");
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        Object stalledHostResolver = Proxy.newProxyInstance(
            hostResolverType.getClassLoader(),
            new Class<?>[] { hostResolverType },
            (proxy, method, args) -> {
                if (!"resolve".equals(method.getName())) {
                    if ("toString".equals(method.getName())) {
                        return "StalledHostResolver";
                    }
                    return null;
                }
                int call = calls.incrementAndGet();
                if (call > 1) {
                    return InetAddress.getLoopbackAddress();
                }
                entered.countDown();
                while (true) {
                    try {
                        if (release.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                            return InetAddress.getLoopbackAddress();
                        }
                    } catch (InterruptedException ignored) {
                        // Simulates a platform resolver that does not honor Future.cancel(true).
                    }
                }
            }
        );

        Constructor<DNSResolver> constructor = DNSResolver.class.getDeclaredConstructor(
            ConnectivityManager.class,
            hostResolverType,
            long.class
        );
        constructor.setAccessible(true);
        // Injected NATIVE query budget. This is the whole budget for the query, not
        // just the stalled lookup: at 75ms a loaded CI runner could not dispatch to
        // host resolution before the operation was already expired, so the seam was
        // skipped entirely and the case failed for machine load. 1s is still tiny
        // next to the 30s caller deadline, so the assertions below still prove the
        // native timeout -- not the caller budget -- is what ends the stall.
        DNSResolver resolver = constructor.newInstance(null, stalledHostResolver, 1_000L);
        try {
            // Caller deadline is deliberately generous. What this case tests is that
            // the injected 1s NATIVE timeout bounds a stalled host resolution -- not
            // that the caller budget does. A tight caller deadline made the query
            // expire before the executor even dispatched it on a loaded CI runner, so
            // the seam below was never reached and the case failed for machine load.
            CompletableFuture<List<String>> first = resolver.queryTXT(
                "llm.pieter.com",
                "one.llm.pieter.com",
                53,
                System.currentTimeMillis() + 30_000L
            );
            require(entered.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "stalled resolver seam was not entered");
            // Measured from seam entry, not from queryTXT: scheduler latency before the
            // resolver starts is not something the native timeout can bound, and
            // including it is what made this assertion load-sensitive. The bound still
            // sits far below the caller deadline, so an unbounded stall fails here.
            long firstStartedNanos = System.nanoTime();
            Throwable firstFailure = first.handle((records, error) -> error)
                .get(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            assertDnsError(rootCause(firstFailure), DNSResolver.DNSError.Type.TIMEOUT);
            require(
                System.nanoTime() - firstStartedNanos < STALL_BOUND_NANOS,
                "stalled lookup exceeded the injected native deadline"
            );
            awaitNoActiveQueries(resolver);

            // The numeric-literal fast path is gone with isNumericAddressLiteral: the
            // native allowlist no longer admits a bare IP, so every resolvable host now
            // goes through HostResolver. Only the recovery lane is exercised here.
            Method registerActiveQuery = DNSResolver.class.getDeclaredMethod(
                "registerActiveQuery"
            );
            registerActiveQuery.setAccessible(true);

            long recoveryStartedNanos = System.nanoTime();
            Object recoveryOperation = registerActiveQuery.invoke(resolver);
            Method resolveServerAddress = DNSResolver.class.getDeclaredMethod(
                "resolveServerAddress",
                recoveryOperation.getClass(),
                String.class,
                long.class
            );
            resolveServerAddress.setAccessible(true);
            @SuppressWarnings("unchecked")
            CompletableFuture<InetAddress> recoveredAddress =
                (CompletableFuture<InetAddress>) resolveServerAddress.invoke(
                    resolver,
                    recoveryOperation,
                    "llm.pieter.com",
                    System.nanoTime() + TimeUnit.SECONDS.toNanos(1)
                );
            require(
                InetAddress.getLoopbackAddress().equals(
                    recoveredAddress.get(1, TimeUnit.SECONDS)
                ),
                "a stalled lookup blocked the resolver recovery lane"
            );
            require(
                System.nanoTime() - recoveryStartedNanos < STALL_BOUND_NANOS,
                "resolver recovery lane exceeded its deadline"
            );
            require(calls.get() == 2, "resolver recovery did not execute a fresh lookup");
        } finally {
            release.countDown();
            resolver.cleanup();
        }
    }

    private static void testExpiredCallerDeadlineBeforeIo() throws Exception {
        AtomicInteger hostResolverCalls = new AtomicInteger();
        DNSResolver resolver = new DNSResolver(
            null,
            host -> {
                hostResolverCalls.incrementAndGet();
                return InetAddress.getLoopbackAddress();
            },
            9_500L
        );
        try {
            CompletableFuture<List<String>> query = resolver.queryTXT(
                "llm.pieter.com",
                "expired.llm.pieter.com",
                53,
                System.currentTimeMillis() - 1L
            );
            expectFutureDnsError(query, DNSResolver.DNSError.Type.TIMEOUT);
            require(hostResolverCalls.get() == 0, "expired query invoked HostResolver");
            awaitNoActiveQueries(resolver);
        } finally {
            resolver.cleanup();
        }
    }

    private static void testRawFailuresDoNotStartUnownedFallback() throws Exception {
        for (int responseFlags : new int[] { 0, 0x8380 }) {
            assertRawFailureDoesNotStartUnownedFallback(responseFlags);
        }
    }

    private static void assertRawFailureDoesNotStartUnownedFallback(int responseFlags) throws Exception {
        Lookup.resetRunCount();
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        CountDownLatch invalidResponseSent = new CountDownLatch(1);
        Thread responder = new Thread(() -> {
            byte[] payload = new byte[2048];
            try {
                DatagramPacket request = new DatagramPacket(payload, payload.length);
                serverSocket.receive(request);
                byte[] invalidResponse = dnsResponse(
                    ((payload[0] & 0xFF) << 8) | (payload[1] & 0xFF),
                    "fallback.llm.pieter.com", new byte[][] { bytes(2, 'o', 'k') });
                invalidResponse[2] = (byte) (responseFlags >>> 8);
                invalidResponse[3] = (byte) responseFlags;
                serverSocket.send(new DatagramPacket(
                    invalidResponse,
                    invalidResponse.length,
                    request.getAddress(),
                    request.getPort()
                ));
                invalidResponseSent.countDown();
            } catch (Exception ignored) {
                // The assertions below expose any failure to exercise the raw-UDP control.
            }
        }, "DNSDeadlineHarnessResponder");
        responder.setDaemon(true);
        responder.start();

        DNSResolver resolver = new DNSResolver(null, host -> loopback, 9_500L);
        try {
            CompletableFuture<List<String>> query = resolver.queryTXT(
                "llm.pieter.com",
                "fallback.llm.pieter.com",
                serverSocket.getLocalPort(),
                System.currentTimeMillis() + 3_000L
            );
            require(
                invalidResponseSent.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                "fallback positive control did not answer raw UDP"
            );
            expectFutureDnsError(query, DNSResolver.DNSError.Type.QUERY_FAILED);
            require(Lookup.getRunCount() == 0, "raw failure started unowned Lookup.run");
            awaitNoActiveQueries(resolver);
        } finally {
            serverSocket.close();
            responder.join(1_000L);
            resolver.cleanup();
        }
    }

    private static void testShortCallerDeadlineBoundsFallback() throws Exception {
        Lookup.resetRunCount();
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        CountDownLatch firstPacketReceived = new CountDownLatch(1);
        AtomicInteger packetCount = new AtomicInteger();
        Thread receiver = new Thread(() -> {
            byte[] payload = new byte[2048];
            while (!serverSocket.isClosed()) {
                try {
                    serverSocket.receive(new DatagramPacket(payload, payload.length));
                    packetCount.incrementAndGet();
                    firstPacketReceived.countDown();
                } catch (Exception ignored) {
                    return;
                }
            }
        }, "DNSDeadlineHarnessReceiver");
        receiver.setDaemon(true);
        receiver.start();

        DNSResolver resolver = new DNSResolver(null, host -> loopback, 9_500L);
        try {
            CompletableFuture<List<String>> query = resolver.queryTXT(
                "llm.pieter.com",
                "short.llm.pieter.com",
                serverSocket.getLocalPort(),
                System.currentTimeMillis() + 200L
            );
            require(
                firstPacketReceived.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                "short-budget raw UDP positive control did not send"
            );
            expectFutureDnsError(query, DNSResolver.DNSError.Type.TIMEOUT);
            Thread.sleep(100L);
            require(packetCount.get() == 1, "deadline allowed another DNS packet");
            require(Lookup.getRunCount() == 0, "deadline allowed legacy Lookup.run");
            awaitNoActiveQueries(resolver);
        } finally {
            serverSocket.close();
            receiver.join(1_000L);
            resolver.cleanup();
        }
    }

    private static void testCancelledIdenticalQueriesReleaseRawUdpWorkers() throws Exception {
        Lookup.resetRunCount();
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        // Exercise raw-UDP worker ownership through the production API 29+ path.
        // The two-lane legacy host resolver deliberately rejects a parallel burst.
        android.net.DnsResolver.reset();
        android.net.DnsResolver.setAnswer(Arrays.asList(loopback));
        DNSResolver resolver = new DNSResolver(null);
        int workerCount = queryExecutor(resolver).getMaximumPoolSize();
        CountDownLatch blockedPacketsReceived = new CountDownLatch(workerCount);
        CountDownLatch freshResponseSent = new CountDownLatch(1);
        AtomicInteger packetCount = new AtomicInteger();
        Thread receiver = new Thread(() -> {
            byte[] payload = new byte[2048];
            while (!serverSocket.isClosed()) {
                try {
                    DatagramPacket request = new DatagramPacket(payload, payload.length);
                    serverSocket.receive(request);
                    int received = packetCount.incrementAndGet();
                    if (received <= workerCount) {
                        blockedPacketsReceived.countDown();
                        continue;
                    }
                    byte[] invalidResponse = dnsResponse(
                        ((payload[0] & 0xFF) << 8) | (payload[1] & 0xFF),
                        "identical.llm.pieter.com", new byte[][] { bytes(2, 'o', 'k') });
                    serverSocket.send(new DatagramPacket(
                        invalidResponse,
                        invalidResponse.length,
                        request.getAddress(),
                        request.getPort()
                    ));
                    freshResponseSent.countDown();
                    return;
                } catch (Exception ignored) {
                    return;
                }
            }
        }, "DNSCancelHarnessReceiver");
        receiver.setDaemon(true);
        receiver.start();

        try {
            long sharedDeadline = System.currentTimeMillis() + 9_000L;
            @SuppressWarnings("unchecked")
            CompletableFuture<List<String>>[] cancelledQueries =
                new CompletableFuture[workerCount];
            for (int index = 0; index < workerCount; index++) {
                cancelledQueries[index] = resolver.queryTXT(
                    "llm.pieter.com",
                    "identical.llm.pieter.com",
                    serverSocket.getLocalPort(),
                    sharedDeadline
                );
            }
            require(
                blockedPacketsReceived.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                "identical operations did not independently occupy every raw-UDP worker"
            );
            require(
                packetCount.get() == workerCount,
                "identical operations did not each emit exactly one raw UDP packet"
            );
            require(
                activeQueryCount(resolver) == workerCount,
                "identical operations did not have independent active ownership"
            );
            require(
                resolver.cancelActiveQueries() == workerCount,
                "cancel count did not include every identical operation"
            );
            for (CompletableFuture<List<String>> cancelledQuery : cancelledQueries) {
                expectFutureDnsError(cancelledQuery, DNSResolver.DNSError.Type.CANCELLED);
            }
            awaitNoActiveQueries(resolver);

            CompletableFuture<List<String>> freshQuery = resolver.queryTXT(
                "llm.pieter.com",
                "identical.llm.pieter.com",
                serverSocket.getLocalPort(),
                sharedDeadline
            );
            require(
                freshResponseSent.await(750, TimeUnit.MILLISECONDS),
                "cancelled raw-UDP work retained the query executor"
            );
            require(freshQuery.get(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS)
                .equals(Arrays.asList("ok")), "fresh raw query did not recover after cancellation");
            require(
                packetCount.get() == workerCount + 1,
                "cancelled operations emitted packets after cancellation"
            );
            require(Lookup.getRunCount() == 0, "fresh query entered unowned fallback");
            require(
                android.net.DnsResolver.getQueryCount() == workerCount + 1,
                "raw queries bypassed independent platform address resolution"
            );
            awaitNoActiveQueries(resolver);
        } finally {
            android.net.DnsResolver.reset();
            serverSocket.close();
            receiver.join(1_000L);
            resolver.cleanup();
        }
    }

    private static void testCancelDuringHostResolutionBlocksRawUdp() throws Exception {
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        CountDownLatch hostResolverEntered = new CountDownLatch(1);
        CountDownLatch releaseHostResolver = new CountDownLatch(1);
        AtomicInteger packetCount = new AtomicInteger();
        Thread receiver = new Thread(() -> {
            byte[] payload = new byte[2048];
            try {
                serverSocket.setSoTimeout(500);
                serverSocket.receive(new DatagramPacket(payload, payload.length));
                packetCount.incrementAndGet();
            } catch (Exception ignored) {
                // A timeout is the expected negative-control outcome.
            }
        }, "DNSCancelHostLookupReceiver");
        receiver.setDaemon(true);
        receiver.start();

        DNSResolver resolver = new DNSResolver(
            null,
            host -> {
                hostResolverEntered.countDown();
                releaseHostResolver.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
                return loopback;
            },
            9_500L
        );
        try {
            CompletableFuture<List<String>> query = resolver.queryTXT(
                "llm.pieter.com",
                "blocked.llm.pieter.com",
                serverSocket.getLocalPort(),
                System.currentTimeMillis() + 3_000L
            );
            require(
                hostResolverEntered.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                "blocked HostResolver control was not entered"
            );
            require(activeQueryCount(resolver) == 1, "blocked HostResolver query was not active");
            require(resolver.cancelActiveQueries() == 1, "blocked query was not cancelled");
            expectFutureDnsError(query, DNSResolver.DNSError.Type.CANCELLED);
            awaitNoActiveQueries(resolver);
            releaseHostResolver.countDown();
            receiver.join(1_000L);
            require(packetCount.get() == 0, "raw UDP started after cancellation during host lookup");
        } finally {
            releaseHostResolver.countDown();
            serverSocket.close();
            receiver.join(1_000L);
            resolver.cleanup();
        }
    }

    private static void testCancelledHostLookupsDoNotRetainQueryWorkers() throws Exception {
        InetAddress loopback = InetAddress.getLoopbackAddress();
        DatagramSocket serverSocket = new DatagramSocket(0, loopback);
        CountDownLatch hostResolversEntered = new CountDownLatch(2);
        CountDownLatch releaseHostResolvers = new CountDownLatch(1);
        AtomicInteger hostResolverCalls = new AtomicInteger();
        DNSResolver resolver = new DNSResolver(
            null,
            host -> {
                hostResolverCalls.incrementAndGet();
                hostResolversEntered.countDown();
                while (true) {
                    try {
                        if (releaseHostResolvers.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                            return loopback;
                        }
                    } catch (InterruptedException ignored) {
                        // Models InetAddress on API levels where interruption is not cooperative.
                    }
                }
            },
            9_500L
        );
        try {
            long deadline = System.currentTimeMillis() + 9_000L;
            CompletableFuture<List<String>> first = resolver.queryTXT(
                "llm.pieter.com",
                "host-one.llm.pieter.com",
                serverSocket.getLocalPort(),
                deadline
            );
            CompletableFuture<List<String>> second = resolver.queryTXT(
                "llm.pieter.com",
                "host-two.llm.pieter.com",
                serverSocket.getLocalPort(),
                deadline
            );
            require(
                hostResolversEntered.await(SEAM_LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                "two uninterruptible HostResolver controls did not enter"
            );
            require(resolver.cancelActiveQueries() == 2, "host operations were not both cancelled");
            expectFutureDnsError(first, DNSResolver.DNSError.Type.CANCELLED);
            expectFutureDnsError(second, DNSResolver.DNSError.Type.CANCELLED);
            awaitNoActiveQueries(resolver);
            awaitQueryExecutorIdle(resolver);

            long failFastStarted = System.nanoTime();
            CompletableFuture<List<String>> saturated = resolver.queryTXT(
                "llm.pieter.com",
                "host-third.llm.pieter.com",
                serverSocket.getLocalPort(),
                deadline
            );
            expectFutureDnsError(saturated, DNSResolver.DNSError.Type.QUERY_FAILED);
            require(
                System.nanoTime() - failFastStarted < TimeUnit.MILLISECONDS.toNanos(750),
                "saturated dedicated host-resolution lane did not fail fast"
            );
            require(hostResolverCalls.get() == 2, "host pool admitted work beyond its two lanes");

            releaseHostResolvers.countDown();
            Thread.sleep(150L);
            serverSocket.setSoTimeout(250);
            try {
                byte[] payload = new byte[2048];
                serverSocket.receive(new DatagramPacket(payload, payload.length));
                throw new AssertionError("raw UDP started after cancelled host resolution");
            } catch (java.net.SocketTimeoutException expected) {
                // Positive negative-control: the live socket observed no post-cancel packet.
            }
            awaitNoActiveQueries(resolver);
        } finally {
            releaseHostResolvers.countDown();
            serverSocket.close();
            resolver.cleanup();
        }
    }

    private static void testPlatformResolverTimeoutCancelsSignal() throws Exception {
        android.net.DnsResolver.reset();
        android.net.DnsResolver.setErrorOnCancel(true);
        Constructor<DNSResolver> constructor = DNSResolver.class.getDeclaredConstructor(
            ConnectivityManager.class,
            DNSResolver.HostResolver.class,
            long.class,
            boolean.class
        );
        constructor.setAccessible(true);
        DNSResolver resolver = constructor.newInstance(
            null,
            (DNSResolver.HostResolver) host -> {
                throw new AssertionError("platform path called the injected HostResolver");
            },
            250L,
            true
        );
        try {
            CompletableFuture<List<String>> timedOut = resolver.queryTXT(
                "llm.pieter.com",
                "platform-timeout.llm.pieter.com",
                53,
                System.currentTimeMillis() + 2_000L
            );
            awaitPlatformQueryCount(1);
            android.os.CancellationSignal timeoutSignal =
                android.net.DnsResolver.getLastCancellationSignal();
            require(timeoutSignal != null, "platform resolver did not receive a cancellation signal");
            require(Boolean.FALSE.equals(android.net.DnsResolver.wasLastSignalInitiallyCancelled()),
                "platform signal lacked a live positive control at query entry");
            expectFutureDnsError(timedOut, DNSResolver.DNSError.Type.TIMEOUT);
            require(timeoutSignal.isCanceled(), "platform timeout did not cancel its signal");
            awaitNoActiveQueries(resolver);

            android.net.DnsResolver.reset();
            android.net.DnsResolver.setThrowOnQuery(true);
            CompletableFuture<List<String>> setupFailure = resolver.queryTXT(
                "llm.pieter.com",
                "platform-setup.llm.pieter.com",
                53,
                System.currentTimeMillis() + 2_000L
            );
            expectFutureDnsError(setupFailure, DNSResolver.DNSError.Type.QUERY_FAILED);
            require(
                android.net.DnsResolver.getLastCancellationSignal().isCanceled(),
                "platform setup failure did not release its cancellation signal"
            );
            awaitNoActiveQueries(resolver);
        } finally {
            android.net.DnsResolver.reset();
            resolver.cleanup();
        }
    }

    private static void awaitPlatformQueryCount(int expected) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
        while (System.nanoTime() < deadline) {
            if (android.net.DnsResolver.getQueryCount() >= expected) {
                return;
            }
            Thread.sleep(5L);
        }
        throw new AssertionError("platform DNS resolver positive control did not run");
    }

    private static void expectFutureDnsError(
        CompletableFuture<?> future,
        DNSResolver.DNSError.Type expectedType
    ) throws Exception {
        try {
            future.get(1, TimeUnit.SECONDS);
            throw new AssertionError("expected future to fail with " + expectedType);
        } catch (ExecutionException error) {
            assertDnsError(rootCause(error), expectedType);
        }
    }

    private static void awaitNoActiveQueries(DNSResolver resolver) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
        while (System.nanoTime() < deadline) {
            if (activeQueryCount(resolver) == 0) {
                return;
            }
            Thread.sleep(5L);
        }
        throw new AssertionError("active query entry survived deadline completion");
    }

    private static int activeQueryCount(DNSResolver resolver) throws Exception {
        Field activeQueries = DNSResolver.class.getDeclaredField("activeQueries");
        activeQueries.setAccessible(true);
        return ((Map<?, ?>) activeQueries.get(resolver)).size();
    }

    private static ThreadPoolExecutor queryExecutor(DNSResolver resolver) throws Exception {
        Field executor = DNSResolver.class.getDeclaredField("executor");
        executor.setAccessible(true);
        return (ThreadPoolExecutor) executor.get(resolver);
    }

    private static void awaitQueryExecutorIdle(DNSResolver resolver) throws Exception {
        ThreadPoolExecutor executor = queryExecutor(resolver);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
        while (System.nanoTime() < deadline) {
            if (executor.getActiveCount() == 0 && executor.getQueue().isEmpty()) {
                return;
            }
            Thread.sleep(5L);
        }
        throw new AssertionError(
            "cancelled host resolution retained general query executor work"
        );
    }

    private static void expectDnsError(
        CheckedRunnable action,
        DNSResolver.DNSError.Type expectedType
    ) throws Exception {
        try {
            action.run();
            throw new AssertionError("expected " + expectedType);
        } catch (Throwable error) {
            assertDnsError(rootCause(error), expectedType);
        }
    }

    private static void assertDnsError(
        Throwable error,
        DNSResolver.DNSError.Type expectedType
    ) {
        require(error instanceof DNSResolver.DNSError, "expected DNSError but got " + error);
        DNSResolver.DNSError dnsError = (DNSResolver.DNSError) error;
        require(dnsError.getType() == expectedType, "expected " + expectedType + " but got " + dnsError);
    }

    private static Throwable rootCause(Throwable error) {
        Throwable current = error;
        while (
            (current instanceof InvocationTargetException ||
                current instanceof ExecutionException ||
                current instanceof java.util.concurrent.CompletionException) &&
            current.getCause() != null
        ) {
            current = current.getCause();
        }
        return current;
    }

    private static byte[] dnsResponse(
        int transactionId,
        String queryName,
        byte[][] answerRdatas
    ) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        writeU16(output, transactionId);
        writeU16(output, 0x8180);
        writeU16(output, 1);
        writeU16(output, answerRdatas.length);
        writeU16(output, 0);
        writeU16(output, 0);
        writeName(output, queryName);
        writeU16(output, 16);
        writeU16(output, 1);

        for (byte[] rdata : answerRdatas) {
            writeU16(output, 0xC00C);
            writeU16(output, 16);
            writeU16(output, 1);
            writeU32(output, 60);
            writeU16(output, rdata.length);
            output.write(rdata);
        }
        return output.toByteArray();
    }

    private static void writeName(ByteArrayOutputStream output, String name) throws Exception {
        for (String label : name.split("\\.")) {
            byte[] bytes = label.getBytes(StandardCharsets.US_ASCII);
            output.write(bytes.length);
            output.write(bytes);
        }
        output.write(0);
    }

    private static void writeU16(ByteArrayOutputStream output, int value) {
        output.write((value >>> 8) & 0xFF);
        output.write(value & 0xFF);
    }

    private static void writeU32(ByteArrayOutputStream output, long value) {
        output.write((int) ((value >>> 24) & 0xFF));
        output.write((int) ((value >>> 16) & 0xFF));
        output.write((int) ((value >>> 8) & 0xFF));
        output.write((int) (value & 0xFF));
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}

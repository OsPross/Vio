// Web installer: finds the newest Vio on GitHub Releases, downloads it over HTTPS and
// checks its hash before anything runs. Public API only, no token.
// C# 5 (csc.exe from .NET Framework).
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace VioSetup
{
    // An error whose message is already one plain sentence for people.
    class SetupError : Exception
    {
        public SetupError(string message) : base(message) { }
    }

    class Release
    {
        public string Version;
        public string ExeName;
        public string ExeUrl;
        public long Size;
        public string Sha256Hex;     // from a *sha256* sums file, if the release has one
        public string Sha512Base64;  // otherwise from electron-builder's latest.yml
        public List<string> Notes = new List<string>();
    }

    static class WebRelease
    {
        static readonly string Api = "https://api.github.com/repos/" + Config.Repo + "/releases/latest";

        static WebRelease()
        {
            try { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288; }
            catch (NotSupportedException) { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12; }
        }

        // ── network ──────────────────────────────────────────────

        static HttpWebResponse Open(string url, bool api)
        {
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttps)
                throw new SetupError(L.S("web.norelease"));
            var req = (HttpWebRequest)WebRequest.Create(uri);
            req.UserAgent = "Vio-Setup";
            req.Accept = api ? "application/vnd.github+json" : "application/octet-stream";
            req.Timeout = 20000;
            req.ReadWriteTimeout = 30000;
            req.AllowAutoRedirect = true;
            req.MaximumAutomaticRedirections = 5;
            try
            {
                var resp = (HttpWebResponse)req.GetResponse();
                // A redirect must never leave HTTPS.
                if (resp.ResponseUri.Scheme != Uri.UriSchemeHttps)
                {
                    resp.Close();
                    throw new SetupError(L.S("web.broken"));
                }
                return resp;
            }
            catch (WebException ex) { throw Explain(ex); }
        }

        static Exception Explain(WebException ex)
        {
            var resp = ex.Response as HttpWebResponse;
            if (resp == null) return new SetupError(L.S("web.offline"));
            int code = (int)resp.StatusCode;
            string remaining = resp.Headers["X-RateLimit-Remaining"];
            resp.Close();
            if (code == 429 || (code == 403 && remaining == "0")) return new SetupError(L.S("web.limit"));
            if (code == 404) return new SetupError(L.S("web.norelease"));
            return new SetupError(L.S("web.server"));
        }

        static string Text(string url, bool api)
        {
            using (var resp = Open(url, api))
            using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                try { return reader.ReadToEnd(); }
                catch (IOException) { throw new SetupError(L.S("web.offline")); }
                catch (WebException ex) { throw Explain(ex); }
            }
        }

        // ── release info ─────────────────────────────────────────

        public static Release Latest()
        {
            Dictionary<string, object> data = null;
            try { data = new JavaScriptSerializer().DeserializeObject(Text(Api, true)) as Dictionary<string, object>; }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            if (data == null) throw new SetupError(L.S("web.norelease"));

            var rel = new Release { Version = (Str(data, "tag_name") ?? "").Trim().TrimStart('v', 'V') };
            string ymlUrl = null, sumsUrl = null;
            var assets = data.ContainsKey("assets") ? data["assets"] as object[] : null;
            if (assets != null)
            {
                foreach (var item in assets)
                {
                    var asset = item as Dictionary<string, object>;
                    if (asset == null) continue;
                    var name = Str(asset, "name") ?? "";
                    var url = Str(asset, "browser_download_url");
                    var lower = name.ToLowerInvariant();
                    if (lower == "latest.yml") ymlUrl = url;
                    else if (lower.Contains("sha256")) sumsUrl = url;
                    else if (rel.ExeUrl == null && lower.StartsWith("vio-setup-") && lower.EndsWith(".exe") && !lower.Contains("web"))
                    {
                        rel.ExeName = name;
                        rel.ExeUrl = url;
                        rel.Size = asset.ContainsKey("size") ? Convert.ToInt64(asset["size"]) : 0;
                    }
                }
            }
            if (rel.Version.Length == 0 || rel.ExeUrl == null) throw new SetupError(L.S("web.norelease"));

            if (sumsUrl != null) rel.Sha256Hex = Sha256From(Text(sumsUrl, false), rel.ExeName);
            if (rel.Sha256Hex == null && ymlUrl != null) rel.Sha512Base64 = Sha512From(Text(ymlUrl, false), rel.ExeName);
            // No checksum means no install.
            if (rel.Sha256Hex == null && rel.Sha512Base64 == null) throw new SetupError(L.S("web.broken"));

            rel.Notes = NotesFrom(Str(data, "body"));
            return rel;
        }

        static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            return d.TryGetValue(key, out v) ? v as string : null;
        }

        // "<64 hex>  Vio-Setup-1.2.3.exe" (sha256sum format, "*" prefix allowed).
        static string Sha256From(string sums, string fileName)
        {
            foreach (var raw in sums.Split('\n'))
            {
                var line = raw.Trim();
                int space = line.IndexOf(' ');
                if (space != 64) continue;
                var name = line.Substring(space).Trim().TrimStart('*');
                if (!name.Equals(fileName, StringComparison.OrdinalIgnoreCase)) continue;
                var hex = line.Substring(0, 64).ToLowerInvariant();
                foreach (var c in hex) if (!Uri.IsHexDigit(c)) return null;
                return hex;
            }
            return null;
        }

        // latest.yml: the sha512 that follows "url: <file>" (or the top-level "path: <file>").
        static string Sha512From(string yml, string fileName)
        {
            string current = null;
            foreach (var raw in yml.Split('\n'))
            {
                var line = raw.Trim().TrimStart('-').Trim();
                int colon = line.IndexOf(':');
                if (colon < 0) continue;
                var key = line.Substring(0, colon).Trim();
                var value = line.Substring(colon + 1).Trim().Trim('\'', '"');
                if (key == "url" || key == "path") current = value;
                else if (key == "sha512" && current != null && current.Equals(fileName, StringComparison.OrdinalIgnoreCase) && value.Length > 0)
                    return value;
            }
            return null;
        }

        static List<string> NotesFrom(string body)
        {
            var notes = new List<string>();
            if (string.IsNullOrEmpty(body)) return notes;
            foreach (var raw in body.Split('\n'))
            {
                var line = raw.Trim();
                if ((line.StartsWith("- ") || line.StartsWith("* ")) && notes.Count < 4)
                    notes.Add(line.Substring(2).Replace("**", "").Trim());
            }
            return notes;
        }

        // ── download ─────────────────────────────────────────────

        // Downloads to path and verifies it. Throws SetupError when anything is off;
        // the caller deletes the file in that case.
        public static void Download(Release rel, string path, Action<long, long> progress)
        {
            using (var resp = Open(rel.ExeUrl, false))
            using (var src = resp.GetResponseStream())
            using (var dst = File.Create(path))
            using (HashAlgorithm hash = rel.Sha256Hex != null ? (HashAlgorithm)SHA256.Create() : SHA512.Create())
            {
                long total = rel.Size > 0 ? rel.Size : resp.ContentLength;
                var buf = new byte[1 << 16];
                long done = 0;
                int n;
                try
                {
                    while ((n = src.Read(buf, 0, buf.Length)) > 0)
                    {
                        dst.Write(buf, 0, n);
                        hash.TransformBlock(buf, 0, n, null, 0);
                        done += n;
                        if (progress != null) progress(done, total);
                    }
                }
                catch (WebException ex) { throw Explain(ex); }
                catch (IOException) { throw new SetupError(L.S("web.offline")); }
                hash.TransformFinalBlock(buf, 0, 0);

                if (rel.Size > 0 && done != rel.Size) throw new SetupError(L.S("web.broken"));
                bool ok = rel.Sha256Hex != null
                    ? Hex(hash.Hash) == rel.Sha256Hex
                    : Convert.ToBase64String(hash.Hash) == rel.Sha512Base64;
                if (!ok) throw new SetupError(L.S("web.broken"));
            }
        }

        static string Hex(byte[] bytes)
        {
            var sb = new StringBuilder(bytes.Length * 2);
            foreach (var b in bytes) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }
    }
}

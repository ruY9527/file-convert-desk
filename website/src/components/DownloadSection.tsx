import { RELEASES_URL, type Copy } from '../config/site';
import { formatBytes, useLatestRelease, type ReleaseAsset } from '../hooks/useLatestRelease';
import { spotlightLeave, spotlightMove } from '../hooks/useSpotlight';
import {
  AppleIcon,
  DownloadIcon,
  ExternalLinkIcon,
  MonitorIcon,
  TerminalIcon,
} from './DownloadIcons';

interface DownloadSectionProps {
  t: Copy;
}

type OsKey = 'macos' | 'windows' | 'linux';

function pickAsset(assets: ReleaseAsset[], os: OsKey): ReleaseAsset | undefined {
  const candidates = assets.filter((a) => a.platform === os);
  if (candidates.length === 0) return undefined;
  const preferred =
    os === 'macos'
      ? /\.dmg$/i
      : os === 'windows'
        ? /\.exe$/i
        : /\.appimage$/i;
  return candidates.find((a) => preferred.test(a.name)) ?? candidates[0];
}

export function DownloadSection({ t }: DownloadSectionProps) {
  const release = useLatestRelease();
  const d = t.download;

  const platforms: {
    os: OsKey;
    label: string;
    icon: typeof AppleIcon;
  }[] = [
    { os: 'macos', label: d.assetMac, icon: AppleIcon },
    { os: 'windows', label: d.assetWin, icon: MonitorIcon },
    { os: 'linux', label: d.assetLinux, icon: TerminalIcon },
  ];

  return (
    <section className="section" id="download">
      <div className="container">
        <div className="section-head" data-reveal>
          <span className="eyebrow">{d.eyebrow}</span>
          <h2 className="section-title">{d.title}</h2>
          <p className="section-subtitle">{d.subtitle}</p>
        </div>

        <div
          className="download-panel spotlight"
          data-reveal
          onMouseMove={spotlightMove}
          onMouseLeave={spotlightLeave}
        >
          {release.status === 'loading' && (
            <div className="download-status" role="status">
              <span className="badge-dot" aria-hidden="true" />
              {d.loading}
            </div>
          )}

          {release.status === 'ready' && (
            <>
              <div className="download-status">
                <span className="release-version">
                  <span className="badge-dot" aria-hidden="true" />
                  {d.latestBadge} · {release.data.tagName}
                </span>
                {release.data.publishedAt && (
                  <span>
                    {d.released} {new Date(release.data.publishedAt).toLocaleDateString()}
                  </span>
                )}
              </div>

              <div className="download-grid">
                {platforms.map(({ os, label, icon: Icon }) => {
                  const asset = pickAsset(release.data.assets, os);
                  const href = asset?.downloadUrl ?? RELEASES_URL;
                  return (
                    <div className="download-card" key={os}>
                      <span className="download-card-icon">
                        <Icon size={18} />
                      </span>
                      <div className="download-card-platform">{label}</div>
                      <div className="download-card-file">
                        {asset
                          ? `${asset.name}${asset.size ? ` · ${formatBytes(asset.size)}` : ''}`
                          : d.noAsset}
                      </div>
                      <a
                        className="btn btn-primary btn-sm"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <DownloadIcon size={15} />
                        {d.latestBadge}
                      </a>
                    </div>
                  );
                })}
              </div>

              <div style={{ textAlign: 'center', marginTop: 22 }}>
                <a
                  className="btn btn-secondary btn-sm"
                  href={release.data.htmlUrl || RELEASES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon size={14} />
                  {d.viewAllReleases}
                </a>
              </div>
            </>
          )}

          {release.status === 'fallback' && (
            <div className="download-fallback">
              <span className="release-version">
                <span className="badge-dot" aria-hidden="true" />
                {d.latestBadge}
              </span>
              <h3 style={{ marginTop: 18 }}>{d.fallbackTitle}</h3>
              <p>{d.fallbackDesc}</p>
              <a
                className="btn btn-primary"
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <DownloadIcon size={16} />
                {d.viewAllReleases}
              </a>
            </div>
          )}

          <div className="download-footnotes">
            <div className="download-footnote">
              <h4>{d.shaNote}</h4>
              <p>{d.shaDesc}</p>
            </div>
            <div className="download-footnote">
              <h4>{d.platformNote}</h4>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

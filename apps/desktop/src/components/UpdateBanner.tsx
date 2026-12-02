import { Download, ExternalLink, X } from 'lucide-react'
import { useEffect } from 'react'
import { BUILD, later, shortSha, snoozed, startUpdateChecks, updateNow, useUpdates } from '../lib/updates'

/** "A new version is ready" (Update now), or "a new version is on GitHub" (the server's turn). */
export function UpdateBanner() {
  const u = useUpdates()
  useEffect(() => startUpdateChecks(), [])
  if (u.server && !snoozed(`s${u.server.sha}`))
    return (
      <div className="update-banner" role="status">
        <Download size={16} />
        <div className="update-text">
          <b>A new version of BrainWaves is ready</b>
          <small>
            Your server has {shortSha(u.server.sha)}; this window still runs {shortSha(BUILD.sha)}.
          </small>
        </div>
        <button className="setting-action primary" onClick={() => void updateNow()}>
          Update now
        </button>
        <button className="icon-button" aria-label="Later" title="Later" onClick={() => later(`s${u.server!.sha}`)}>
          <X size={14} />
        </button>
      </div>
    )
  if (u.github && !snoozed(`g${u.github.latest}`))
    return (
      <div className="update-banner" role="status">
        <Download size={16} />
        <div className="update-text">
          <b>A new version of BrainWaves is on GitHub</b>
          <small>
            {u.github.ahead === 1 ? '1 change' : `${u.github.ahead} changes`}, the latest: “{u.github.message}”. Your server hasn’t installed it yet: update the BrainWaves container (in Cosmos, or
            your Docker host), then this app offers Update now.
          </small>
        </div>
        <a className="setting-action" href={u.github.url} target="_blank" rel="noreferrer">
          <ExternalLink size={13} /> What’s new
        </a>
        <button className="icon-button" aria-label="Later" title="Later" onClick={() => later(`g${u.github!.latest}`)}>
          <X size={14} />
        </button>
      </div>
    )
  return null
}

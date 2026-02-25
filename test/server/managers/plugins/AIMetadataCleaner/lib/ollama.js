const http = require('http')
const https = require('https')

class OllamaClient {
  /**
   * @param {string} baseUrl
   * @param {string} model
   */
  constructor(baseUrl, model) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.model = model
  }

  /**
   * Send a prompt to Ollama and get a response
   * @param {string} prompt
   * @param {Object} [options]
   * @param {number} [options.temperature=0.3]
   * @returns {Promise<string>}
   */
  async generate(prompt, options = {}) {
    const body = JSON.stringify({
      model: this.model,
      prompt,
      stream: false,
      options: {
        temperature: options.temperature || 0.3,
        num_predict: options.num_predict || 1024
      }
    })

    const response = await this._request('POST', '/api/generate', body)
    return response.response || ''
  }

  /**
   * Check if Ollama is reachable and model is available
   * @returns {Promise<{available: boolean, error?: string}>}
   */
  async checkHealth() {
    try {
      const tags = await this._request('GET', '/api/tags')
      const models = tags.models || []
      const hasModel = models.some((m) => m.name === this.model || m.name === `${this.model}:latest`)
      if (!hasModel) {
        return { available: false, error: `Model "${this.model}" not found. Available: ${models.map((m) => m.name).join(', ')}` }
      }
      return { available: true }
    } catch (error) {
      return { available: false, error: `Cannot reach Ollama at ${this.baseUrl}: ${error.message}` }
    }
  }

  /**
   * @param {string} method
   * @param {string} path
   * @param {string} [body]
   * @returns {Promise<Object>}
   */
  _request(method, path, body) {
    return new Promise((resolve, reject) => {
      const url = new URL(this.baseUrl + path)
      const client = url.protocol === 'https:' ? https : http

      const req = client.request(
        {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname,
          method,
          headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {},
          timeout: 120000
        },
        (res) => {
          let data = ''
          res.on('data', (chunk) => (data += chunk))
          res.on('end', () => {
            try {
              resolve(JSON.parse(data))
            } catch {
              reject(new Error(`Invalid JSON response: ${data.substring(0, 200)}`))
            }
          })
        }
      )

      req.on('error', reject)
      req.on('timeout', () => {
        req.destroy()
        reject(new Error('Request timed out'))
      })
      if (body) req.write(body)
      req.end()
    })
  }
}

module.exports = OllamaClient

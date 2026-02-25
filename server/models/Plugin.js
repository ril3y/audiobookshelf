const { DataTypes, Model } = require('sequelize')

class Plugin extends Model {
  constructor(values, options) {
    super(values, options)

    /** @type {string} */
    this.id
    /** @type {string} */
    this.name
    /** @type {string} */
    this.version
    /** @type {boolean} */
    this.isEnabled
    /** @type {Object} */
    this.config
    /** @type {Object} */
    this.state
    /** @type {Date} */
    this.createdAt
    /** @type {Date} */
    this.updatedAt
  }

  toJSONForClient() {
    return {
      id: this.id,
      name: this.name,
      version: this.version,
      isEnabled: this.isEnabled,
      config: this.config,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    }
  }

  /**
   * Initialize model
   * @param {import('sequelize').Sequelize} sequelize
   */
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true
        },
        name: {
          type: DataTypes.STRING,
          allowNull: false,
          unique: true
        },
        version: {
          type: DataTypes.STRING,
          defaultValue: '0.0.0'
        },
        isEnabled: {
          type: DataTypes.BOOLEAN,
          defaultValue: true
        },
        config: {
          type: DataTypes.JSON,
          defaultValue: {}
        },
        state: {
          type: DataTypes.JSON,
          defaultValue: {}
        }
      },
      {
        sequelize,
        modelName: 'plugin'
      }
    )
  }
}

module.exports = Plugin

/**
 * 小程序相关配置
 * logo：企业logo 登录页使用
 * appName: 小程序名称
 * companyName： 企业名称 隐私政策用
 * telphone：客服电话 隐私政策用
 * address： 企业地址
 * share：小程序分享配置
 */
let setting = {
  logo: '/static/login_logo.png',
  logoWhite: '/static/login_logo.png',
  logoSquare: '/static/login_logo.png',
  logoIcon: '/static/login_logo.png',
  miniNavLogo: '/static/login_logo.png',
  loginBackground: '/static/login_glass.png',
  homeLogoWhiteBg: '/static/login_logo.png',
  homeBannerImages: [],
  shareImage: '/static/home_vault_bg.jpg',
  agentApplyBackground: '/static/home_vault_bg.jpg',
  inviteBackground: '/static/home_vault_bg.jpg',
  appName: '一合通',
  companyName: '请配置运营主体',
  telphone: '',
  qq: '',
  weixin: '',
  customerServiceQrCode: '',
  address: '',
  inviteEnabled: true,
  serviceAssistantEnabled: true,
  startContractEnabled: true,
  aiContractEnabled: true,
  contractAuditEnabled: true,
  contractCompareEnabled: true,
  rechargeEnabled: true,
  videoRecordingEnabled: true,
  personalRegisterGiftContractCount: 2,
  enterpriseRegisterGiftContractCount: 2,
  share: {
    title: '便捷签署电子合同，用一合通',
    desc: '',
    path: '/pages/home/index',
    imageUrl: '/static/home_vault_bg.jpg',
  },
};

export default setting;

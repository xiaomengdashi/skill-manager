/**
 * ClawHub 的分页上限。核心会拒绝更大的值，界面按它翻页——两边共用同一个常量，
 * 免得界面请求的条数超过核心允许的上限，榜单一打开就报「参数无效」。
 */
/** 榜单每页最多返回的条数。 */
export const CLAWHUB_LIST_PAGE_SIZE = 10;
/** 搜索一次最多返回的条数。 */
export const CLAWHUB_SEARCH_MAX = 100;
